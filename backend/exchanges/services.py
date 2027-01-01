import os
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

import requests
from django.core.cache import cache
from django.db import IntegrityError
from django.db.models import OuterRef, Subquery
from django.utils import timezone as dj_timezone

from .models import AccountConversion, CurrencyPair, ExchangeRate, DailyRate

USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
_SESSION = requests.Session()
_CACHE_MISS = object()


def _cached_fetch(key, ttl, fail_ttl, fetcher):
    """Cachea respuestas de APIs externas (y fallos breves) para compartirlas entre peticiones."""
    value = cache.get(key, _CACHE_MISS)
    if value is not _CACHE_MISS:
        return value
    value = fetcher()
    cache.set(key, value, ttl if value is not None else fail_ttl)
    return value


def _decimal(value):
    try:
        value = str(value).strip().replace(' ', '')
        if ',' in value and '.' in value:
            if value.rfind(',') > value.rfind('.'):
                value = value.replace('.', '').replace(',', '.')
            else:
                value = value.replace(',', '')
        elif ',' in value:
            value = value.replace(',', '.')
        return Decimal(value)
    except (InvalidOperation, AttributeError, ValueError):
        return None


def fetch_dolarapi_rate(currency: str):
    """Tasa oficial (dolarapi.com) para 'USD' o 'EUR'. Devuelve el promedio oficial."""
    slug = {'USD': 'dolares', 'EUR': 'euros'}.get(currency.upper())
    if not slug:
        return None
    return _cached_fetch(
        f'dolarapi:{slug}', 600, 60,
        lambda: _fetch_dolarapi_rate(slug),
    )


def _fetch_dolarapi_rate(slug):
    try:
        resp = _SESSION.get(
            f'https://ve.dolarapi.com/v1/{slug}',
            headers={'User-Agent': USER_AGENT, 'Accept': 'application/json'},
            timeout=10,
        )
        if resp.status_code != 200:
            return None
        data = resp.json()
        for item in data:
            if item.get('fuente') == 'oficial' and item.get('promedio') is not None:
                return _decimal(item['promedio'])
        return None
    except (requests.RequestException, ValueError, TypeError):
        return None


def fetch_bcv_rates():
    """Compat: USD/EUR oficiales desde v1/dolares y v1/euros (dolarapi)."""
    rates = {}
    for currency in ('USD', 'EUR'):
        value = fetch_dolarapi_rate(currency)
        if value is not None:
            rates[f'{currency.lower()}_bs'] = value
    return rates


def fetch_binance_p2p_usdt_ves():
    """Precio de venta USDT→Bs: promedio de los últimos 10 anuncios de venta
    con precio verosímil (los anuncios con historial de órdenes tienen prioridad)."""
    return _cached_fetch(
        'p2p:usdt_ves', 300, 60,
        _fetch_binance_p2p_usdt_ves,
    )


def _fetch_binance_p2p_usdt_ves():
    try:
        resp = _SESSION.post(
            'https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search',
            json={"asset": "USDT", "fiat": "VES", "tradeType": "SELL", "page": 1, "rows": 10, "payTypes": []},
            headers={'User-Agent': USER_AGENT, 'Content-Type': 'application/json'},
            timeout=10,
        )
        if resp.status_code != 200:
            return None
        data = resp.json().get('data')
        if not data:
            return None
        candidates = []
        for adv in data:
            price = _decimal(adv.get('adv', {}).get('price'))
            if price is None or not (1 <= price <= 10000):
                continue
            merchant = adv.get('advertiser') or {}
            candidates.append((price, bool(merchant.get('monthlyOrderCount'))))
        if not candidates:
            return None
        candidates.sort(key=lambda item: (not item[1]))
        take = candidates[:10]
        mean = sum(c[0] for c in take) / len(take)
        return _decimal(mean)
    except (requests.RequestException, ValueError, KeyError, TypeError):
        return None


def _round2(value):
    """Redondeo a 2 decimales para las tasas sugeridas de referencia."""
    if value is None:
        return None
    try:
        return Decimal(str(value)).quantize(Decimal('0.01'))
    except (InvalidOperation, ValueError):
        return None


def suggest_daily_rates(user=None):
    """Valores sugeridos para el registro de hoy: intento de fetch, si no, último valor guardado."""
    bcv = fetch_bcv_rates()
    usdt = fetch_binance_p2p_usdt_ves()
    # Las tasas son generales y compartidas por todos los usuarios.
    last = DailyRate.objects.order_by('-date').only('usd_bs', 'eur_bs', 'usdt_bs').first()

    def pick_choice(new, fallback_key, default=None):
        if new is not None:
            return new
        if last is not None and getattr(last, fallback_key) is not None:
            return getattr(last, fallback_key)
        return default

    sources = []
    value_usd = None
    value_eur = None
    value_usdt = None

    if bcv.get('usd_bs') is not None:
        value_usd = bcv['usd_bs']
        sources.append('dolarapi')
    else:
        value_usd = pick_choice(None, 'usd_bs')
        if value_usd is not None:
            sources.append('último')
    if bcv.get('eur_bs') is not None:
        value_eur = bcv['eur_bs']
        sources.append('dolarapi')
    else:
        value_eur = pick_choice(None, 'eur_bs')
        if value_eur is not None:
            sources.append('último')
    if usdt is not None:
        value_usdt = usdt
        sources.append('p2p')
    else:
        value_usdt = pick_choice(None, 'usdt_bs')
        if value_usdt is not None:
            sources.append('último')

    return {
        'usd_bs': str(_round2(value_usd)) if value_usd is not None else None,
        'eur_bs': str(_round2(value_eur)) if value_eur is not None else None,
        'usdt_bs': str(_round2(value_usdt)) if value_usdt is not None else None,
        'sources': ' + '.join(dict.fromkeys(sources)) or 'manual',
    }


def capture_today_if_missing(user=None, suggestion=None):
    """Guarda automáticamente el registro general de hoy si aún no existe."""
    today = dj_timezone.localdate()
    if DailyRate.objects.filter(date=today).exists():
        return None
    if suggestion is None:
        suggestion = suggest_daily_rates()
    if not any(suggestion.get(k) for k in ('usd_bs', 'eur_bs', 'usdt_bs')):
        return None
    try:
        return DailyRate.objects.create(
            date=today,
            usd_bs=suggestion.get('usd_bs') or None,
            eur_bs=suggestion.get('eur_bs') or None,
            usdt_bs=suggestion.get('usdt_bs') or None,
            sources=suggestion.get('sources', 'auto'),
            notes='Captura automática',
        )
    except IntegrityError:
        # Otra petición concurrente ya creó el registro del día
        return None


def reference_rates(user=None, row=None):
    """Tasas generales del día para conversión (lo más reciente en DailyRate).
    Devuelve {'usd_bs', 'eur_bs', 'usdt_bs'} con fallback a valores de referencia de entorno.
    Acepta `row` para reutilizar una fila ya cargada y evitar consultas repetidas."""
    if row is None:
        row = DailyRate.objects.only('usd_bs', 'eur_bs', 'usdt_bs').order_by('-date').first()
    usd_bs = row.usd_bs if row and row.usd_bs is not None else None
    eur_bs = row.eur_bs if row and row.eur_bs is not None else None
    usdt_bs = row.usdt_bs if row and row.usdt_bs is not None else None
    usd_bs = usd_bs or _decimal(os.getenv('USD_VES_REFERENCE', '60.00'))
    eur_bs = eur_bs or (usd_bs * Decimal('1.16'))
    usdt_bs = usdt_bs or (usd_bs + usd_bs * Decimal('0.005'))
    return {'usd_bs': usd_bs, 'eur_bs': eur_bs, 'usdt_bs': usdt_bs}


def usd_equivalent(user, amount, currency, rates=None):
    """Convierte un monto en su moneda a USD equivalente con las tasas del día.
    - USD, USDT → 1:1 (USDT ≈ USD)
    - VES → monto / tasas_usdt_bs (Binance P2P del día, fallback BCV)
    - EUR → monto * eur_bs / usdt_bs
    - Otras → None (no convertible: se excluye del total)
    Acepta `rates` (resultado de reference_rates) para no consultar la BD en cada llamada.
    """
    try:
        amount = Decimal(str(amount))
    except (InvalidOperation, TypeError, ValueError):
        return None
    currency = (currency or '').upper()
    if currency == 'USD':
        return amount
    if currency == 'USDT':
        return amount
    if rates is None:
        rates = reference_rates()
    if currency == 'VES':
        rate = rates['usdt_bs']
        return amount / rate if rate else None
    if currency == 'EUR':
        rate = rates['usdt_bs']
        eur = rates['eur_bs']
        if rate and eur:
            return amount * eur / rate
        return None
    return None

DEMO_RATES = {
    'BTC/USDT': Decimal('64000.00'),
}

BINANCE_SYMBOLS = {
    'BTC/USDT': 'BTCUSDT',
    'USDT/BTC': 'USDTBTC',
}

LIVE_RATE_TTL_SECONDS = 60


def fetch_binance_price(symbol: str):
    if not symbol:
        return None
    return _cached_fetch(
        f'binance:{symbol}', 30, 15,
        lambda: _fetch_binance_price(symbol),
    )


def _fetch_binance_price(symbol):
    for base in ('https://api.binance.com', 'https://api1.binance.com'):
        try:
            resp = _SESSION.get(f"{base}/api/v3/ticker/price?symbol={symbol}", timeout=6)
            if resp.status_code == 200:
                data = resp.json()
                return Decimal(str(data['price']))
        except requests.RequestException:
            continue
    return None


def demo_rate_for(pair_name: str):
    if pair_name in DEMO_RATES:
        return DEMO_RATES[pair_name]
    if pair_name == 'USD/VES':
        return Decimal(os.getenv('USD_VES_REFERENCE', '60.00'))
    if pair_name == 'USDT/VES':
        usd_ves = Decimal(os.getenv('USD_VES_REFERENCE', '60.00'))
        usdt_usd = DEMO_RATES.get('USDT/USD', Decimal('1.00'))
        return (usd_ves * usdt_usd).quantize(Decimal('0.01'))
    return None


def latest_rates():
    rates = {}
    for pair in CurrencyPair.objects.filter(is_active=True):
        latest = pair.rates.order_by('-date').first()
        rates[pair.name] = latest
    return rates


def build_board(force: bool = False):
    latest_qs = ExchangeRate.objects.filter(pair=OuterRef('pk')).order_by('-date')
    pairs = list(
        CurrencyPair.objects.filter(is_active=True).annotate(
            latest_rate=Subquery(latest_qs.values('rate')[:1]),
            latest_source=Subquery(latest_qs.values('source')[:1]),
            latest_date=Subquery(latest_qs.values('date')[:1]),
        )
    )
    now_utc = datetime.now(timezone.utc)
    board = []
    for pair in pairs:
        rate = pair.latest_rate
        source = pair.latest_source
        updated_at = pair.latest_date
        age_seconds = int((now_utc - updated_at).total_seconds()) if updated_at else None

        should_refresh = (
            force
            or pair.source == 'live' and pair.auto_refresh
            and (updated_at is None or (age_seconds or 10 ** 9) > LIVE_RATE_TTL_SECONDS)
        )
        if should_refresh:
            symbol = BINANCE_SYMBOLS.get(pair.name)
            price = fetch_binance_price(symbol) if symbol else None
            if price:
                new_rate = ExchangeRate.objects.create(pair=pair, rate=price, source='binance')
                rate = new_rate.rate
                source = new_rate.source
                updated_at = new_rate.date
                age_seconds = 0

        if rate is None:
            rate = demo_rate_for(pair.name)
            source = 'demo'

        board.append({
            'pair': pair.name,
            'rate': str(rate),
            'source': source,
            'age_seconds': age_seconds,
            'updated_at': updated_at.isoformat() if updated_at else None,
        })
    return board


def upsert_pair(name: str, source: str, auto_refresh: bool = False):
    try:
        base, quote = name.split('/')
    except ValueError:
        raise ValueError(f"Par inválido: {name}. Usa el formato BASE/QUOTE.")
    pair, _ = CurrencyPair.objects.get_or_create(
        base_currency=base,
        quote_currency=quote,
        defaults={'source': source, 'auto_refresh': auto_refresh},
    )
    return pair


def create_account_conversion(
    user, from_account, to_account, from_amount, to_amount=None, rate=None,
    notes='', date=None,
):
    """Registra una conversión entre dos cuentas propias y mueve sus saldos."""
    from django.db import transaction as db_transaction
    from accounts.models import Account
    from transactions.services import apply_delta

    from_id = getattr(from_account, 'pk', from_account)
    to_id = getattr(to_account, 'pk', to_account)
    if from_id == to_id:
        raise ValueError('Elige dos cuentas diferentes para convertir.')
    try:
        from_dec = Decimal(str(from_amount))
    except (InvalidOperation, TypeError, ValueError):
        raise ValueError('El monto a convertir debe ser un número válido.')
    if from_dec <= 0:
        raise ValueError('El monto a convertir debe ser mayor que cero.')
    if rate in (None, ''):
        rate_dec = None
    else:
        try:
            rate_dec = Decimal(str(rate))
        except (InvalidOperation, TypeError, ValueError):
            raise ValueError('La tasa debe ser un número válido.')
        if rate_dec <= 0:
            raise ValueError('La tasa debe ser mayor que cero.')
    if to_amount in (None, ''):
        if rate_dec is None:
            to_dec = from_dec
        else:
            to_dec = (from_dec * rate_dec).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    else:
        try:
            to_dec = Decimal(str(to_amount))
        except (InvalidOperation, TypeError, ValueError):
            raise ValueError('El monto recibido debe ser un número válido.')
        if to_dec <= 0:
            raise ValueError('El monto recibido debe ser mayor que cero.')
    if rate_dec is None:
        rate_dec = (to_dec / from_dec).quantize(Decimal('0.0000000001'), rounding=ROUND_HALF_UP)
    if date in (None, ''):
        date = dj_timezone.now()

    with db_transaction.atomic():
        accounts = {
            acc.pk: acc
            for acc in Account.objects.select_for_update().filter(
                pk__in=[from_id, to_id], user=user,
            )
        }
        if len(accounts) != 2:
            raise ValueError('Una de las cuentas no existe o no te pertenece.')
        from_acc = accounts[from_id]
        to_acc = accounts[to_id]
        if not from_acc.is_active or not to_acc.is_active:
            raise ValueError('Las cuentas deben estar activas para convertir.')
        conversion = AccountConversion.objects.create(
            user=user,
            from_account=from_acc,
            to_account=to_acc,
            from_amount=from_dec,
            to_amount=to_dec,
            rate=rate_dec,
            notes=(notes or '').strip()[:255],
            date=date,
        )
        apply_delta(from_acc, -from_dec)
        apply_delta(to_acc, to_dec)
    return conversion


def delete_account_conversion(conversion):
    """Elimina una conversión y devuelve los saldos a las cuentas."""
    from django.db import transaction as db_transaction
    from accounts.models import Account
    from transactions.services import apply_delta

    with db_transaction.atomic():
        accounts = {
            acc.pk: acc
            for acc in Account.objects.select_for_update().filter(
                pk__in=[conversion.from_account_id, conversion.to_account_id],
            )
        }
        from_acc = accounts.get(conversion.from_account_id)
        to_acc = accounts.get(conversion.to_account_id)
        if from_acc is not None:
            apply_delta(from_acc, conversion.from_amount)
        if to_acc is not None:
            apply_delta(to_acc, -conversion.to_amount)
        conversion.delete()


def resolve_rate(pair_name: str, amount: Decimal):
    """Convert 'amount' from base to quote using the latest known rate (or demo fallback)."""
    base, quote = pair_name.split('/')
    latest_qs = ExchangeRate.objects.filter(pair=OuterRef('pk')).order_by('-date')
    pair = CurrencyPair.objects.filter(
        base_currency=base, quote_currency=quote
    ).annotate(latest_rate=Subquery(latest_qs.values('rate')[:1])).first()
    rate = pair.latest_rate if pair else None
    if rate is None:
        rate = demo_rate_for(pair_name)
    if rate is None:
        raise ValueError(f"No hay tasa disponible para {pair_name}.")
    return amount * rate
