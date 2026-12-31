from decimal import Decimal, ROUND_HALF_UP


def _money(value):
    return value.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)


def simulate_savings(annual_rate, initial_amount, monthly_contribution, term_months):
    """Simula una cuenta de ahorros con interés compuesto mensual.

    La tasa anual se convierte a tasa mensual nominal (anual / 12). El interés
    se calcula sobre el saldo al inicio del mes y el abono mensual se agrega al
    final del mes.
    """
    annual_rate = Decimal(str(annual_rate or 0))
    balance = _money(Decimal(str(initial_amount or 0)))
    monthly = _money(Decimal(str(monthly_contribution or 0)))
    months = max(1, min(int(term_months or 1), 600))
    monthly_rate = annual_rate / Decimal('100') / Decimal('12')

    contributed = balance
    schedule = []
    for month in range(1, months + 1):
        interest = _money(balance * monthly_rate)
        balance = balance + interest + monthly
        contributed += monthly
        accumulated_interest = balance - contributed
        schedule.append({
            'month': month,
            'balance': float(_money(balance)),
            'contributed': float(_money(contributed)),
            'interest': float(_money(accumulated_interest)),
        })

    final_balance = _money(balance)
    total_contributions = _money(contributed)
    interest_earned = _money(final_balance - total_contributions)
    return {
        'annual_rate': float(annual_rate),
        'monthly_rate_percent': float(annual_rate / Decimal('12')),
        'term_months': months,
        'currency': None,  # lo completa la vista con la configuración
        'final_balance': float(final_balance),
        'total_contributions': float(total_contributions),
        'interest_earned': float(interest_earned),
        'schedule': schedule,
    }
