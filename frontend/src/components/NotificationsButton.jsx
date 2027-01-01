import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, BellRing, CheckCircle2, HandCoins, XCircle } from 'lucide-react';
import api, { errorMessage, getCached, isCanceled } from '../api/axios';
import { Badge, Button, Modal, PanelLoader } from './ui';
import { useToast } from './toast-context';
import useAutoRefresh from '../hooks/useAutoRefresh';

function formatDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('es-VE', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

function kindMeta(kind) {
  if (kind === 'split_invitation') return { icon: HandCoins, tone: 'tile--primary' };
  if (kind === 'split_expense') return { icon: HandCoins, tone: 'tile--hot' };
  if (kind === 'split_invitation_accepted') return { icon: CheckCircle2, tone: 'tile--mint' };
  if (kind === 'split_invitation_rejected') return { icon: XCircle, tone: 'tile--hot' };
  return { icon: Bell, tone: 'tile--violet' };
}

function NotificationItem({ notification, busy, onAccept, onReject, onClose }) {
  const { icon: Icon, tone } = kindMeta(notification.kind);
  const invitation = notification.invitation;
  const pending = notification.kind === 'split_invitation' && invitation?.status === 'pending';
  return (
    <article className={`notif-item ${notification.is_read ? '' : 'notif-item--unread'}`.trim()}>
      <div className="notif-item__head">
        <span className={`tile ${tone}`} aria-hidden="true"><Icon size={16} /></span>
        <div className="notif-item__content">
          <p className="notif-item__title">{notification.title}</p>
          <p className="notif-item__msg">{notification.message}</p>
        </div>
      </div>
      <div className="notif-item__foot">
        <time className="notif-item__time" dateTime={notification.created_at}>{formatDate(notification.created_at)}</time>
        {pending && (
          <div className="notif-item__actions">
            <Button
              variant="emerald"
              size="sm"
              loading={busy}
              disabled={busy}
              onClick={() => onAccept(notification)}
            >
              Aceptar
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => onReject(notification)}
            >
              Rechazar
            </Button>
          </div>
        )}
        {!pending && invitation && (
          <div className="notif-item__actions">
            {invitation.status === 'accepted' && <Badge tone="emerald">Aceptada</Badge>}
            {invitation.status === 'rejected' && <Badge tone="rose">Rechazada</Badge>}
            {invitation.status === 'cancelled' && <Badge tone="neutral">Cancelada</Badge>}
            {invitation.status === 'accepted' && invitation.group && (
              <Link
                to={`/splits/${invitation.group}`}
                className="lb-btn lb-btn--sm"
                onClick={onClose}
              >
                <span className="lb-btn__label">Abrir grupo</span>
              </Link>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

export default function NotificationsButton({ variant = 'topbar' }) {
  const notify = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(
    (force = false) => {
      setError('');
      return getCached('/splits/notifications/', {}, { ttl: 15000, force })
        .then((res) => {
          const data = res.data;
          setItems(Array.isArray(data) ? data : data?.results || []);
        })
        .catch((err) => {
          if (!isCanceled(err)) setError(errorMessage(err, 'No se pudieron cargar las notificaciones.'));
        })
        .finally(() => setLoading(false));
    },
    []
  );

  useEffect(() => {
    load();
  }, [load]);

  useAutoRefresh(() => {
    load(true);
  }, 30000);

  const count = items.filter(
    (n) => !n.is_read || (n.kind === 'split_invitation' && n.invitation?.status === 'pending')
  ).length;
  const label = count > 0 ? `Notificaciones (${count} pendientes)` : 'Notificaciones';

  const openPanel = () => {
    setOpen(true);
    setItems((current) => current.map((n) => ({ ...n, is_read: true })));
    api.post('/splits/notifications/read-all/')
      .catch(() => {})
      .finally(() => load(true));
  };

  const closePanel = () => setOpen(false);

  const acceptInvite = async (notification) => {
    const invitation = notification.invitation;
    if (!invitation?.id) return;
    setBusyId(invitation.id);
    try {
      const res = await api.post(`/splits/invitations/${invitation.id}/accept/`);
      notify(res.data?.detail || 'Invitación aceptada', 'success');
      setOpen(false);
      load(true);
      if (res.data?.group_id) navigate(`/splits/${res.data.group_id}`);
    } catch (err) {
      notify(errorMessage(err), 'danger');
      load(true);
    } finally {
      setBusyId(null);
    }
  };

  const rejectInvite = async (notification) => {
    const invitation = notification.invitation;
    if (!invitation?.id) return;
    setBusyId(invitation.id);
    try {
      const res = await api.post(`/splits/invitations/${invitation.id}/reject/`);
      notify(res.data?.detail || 'Invitación rechazada', 'info');
      load(true);
    } catch (err) {
      notify(errorMessage(err), 'danger');
    } finally {
      setBusyId(null);
    }
  };

  const badge = count > 0 ? (
    <span className="app-bell__badge" aria-hidden="true">{count > 9 ? '9+' : count}</span>
  ) : null;

  return (
    <>
      {variant === 'cluster' ? (
        <button type="button" className="app-bell" onClick={openPanel} aria-label={label} title={label}>
          {count > 0 ? <BellRing size={21} aria-hidden="true" /> : <Bell size={21} aria-hidden="true" />}
          {badge}
        </button>
      ) : (
        <button type="button" className="lb-icon app-bell" onClick={openPanel} aria-label={label} title={label}>
          {count > 0 ? <BellRing size={19} aria-hidden="true" /> : <Bell size={19} aria-hidden="true" />}
          {badge}
        </button>
      )}

      <Modal open={open} onClose={closePanel} title="Notificaciones">
        <div className="notif-list">
          {loading && items.length === 0 ? (
            <PanelLoader text="Cargando notificaciones…" />
          ) : items.length === 0 ? (
            <div className="notif-empty">
              <span className="tile tile--violet" aria-hidden="true"><Bell size={20} /></span>
              <p>{error || 'No tienes notificaciones por ahora.'}</p>
            </div>
          ) : (
            items.map((n) => (
              <NotificationItem
                key={n.id}
                notification={n}
                busy={busyId === n.invitation?.id}
                onAccept={acceptInvite}
                onReject={rejectInvite}
                onClose={closePanel}
              />
            ))
          )}
        </div>
      </Modal>
    </>
  );
}
