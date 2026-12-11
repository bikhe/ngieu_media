import { useEffect, useState, useCallback, useRef } from 'react';
import { Checkbox, FormControlLabel, Link, Box, Container, Typography, Card, Button, Avatar, IconButton, Chip, Tabs, Tab, CircularProgress, Dialog, DialogTitle, DialogContent, DialogActions, TextField, Stack, Paper, MenuItem, Select, FormControl, InputLabel, OutlinedInput, Divider, Pagination, ToggleButton, ToggleButtonGroup, Accordion, AccordionSummary, AccordionDetails, Tooltip } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { format, parseISO } from 'date-fns';
import toast, { Toaster } from 'react-hot-toast';
import { Edit as EditIcon, Delete as DeleteIcon, Chat as ChatIcon, Send as SendIcon, Inventory2 as Inventory2Icon, Link as LinkIcon, Timer as TimerIcon, ViewList as ViewListIcon, CalendarMonth as CalendarIcon, ExpandMore as ExpandMoreIcon, Description as DescriptionIcon } from '@mui/icons-material';

import api from '../../services/api';
import type { Event, AppUser, Location as ApiLocation, Comment, Equipment } from '../../services/api';
import { useUpdatesBroker } from '../../services/useUpdatesBroker';
import type { UpdateLog } from '../../services/useUpdatesBroker';
import { CalendarView } from '../../components/CalendarView';
import axios from 'axios';

interface DashParticipant {
  id: number;
  username: string;
  first_name?: string;
  last_name?: string;
  phone_number?: string;
}

interface DashParticipantDetails {
  role_id?: number;
  location_id?: number;
}

interface DashEvent extends Event {
  responsible_person?: { id: number; username?: string; first_name?: string; last_name?: string; phone_number?: string } | null;
  media_participants?: DashParticipant[];
  participant_details?: Record<string, DashParticipantDetails>;
  booked_equipment?: { id: number; name?: string }[];
}

interface EventRole {
  id: number;
  name: string;
}

interface Paginated<T> {
  count: number;
  results: T[];
}

interface EventFormPayload {
  title: string;
  date: string;
  time: string;
  end_time: string;
  deadline: string | null;
  location_ids: number[];
  short_comment: string;
  content_type: string;
  document_link: string;
  result_link: string;
  max_participants: number;
  equipment_ids: number[];
}

const getErrorMessage = (err: unknown, fallback: string): string => {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { error?: string } | undefined;
    return data?.error || fallback;
  }
  return fallback;
};

const Dashboard = () => {
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [events, setEvents] = useState<DashEvent[]>([]);
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [locations, setLocations] = useState<ApiLocation[]>([]);
  const [eventRoles, setEventRoles] = useState<EventRole[]>([]);
  const [mediaUsers, setMediaUsers] = useState<AppUser[]>([]);
  const [createLocation, setCreateLocation] = useState({ open: false, name: '' });
  const [createRole, setCreateRole] = useState({ open: false, name: '' });
  const [assignModal, setAssignModal] = useState({ open: false, eventId: null as number | null, user_id: '' as string | number, role_id: '' as string | number, location_id: '' as string | number });

  const [user, setUser] = useState<AppUser | null>(null);
  const [tab, setTab] = useState('ALL');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const pageSize = 50;
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  
  const [modal, setModal] = useState({ open: false, id: null as number | null });

  const [form, setForm] = useState<EventFormPayload>({
    title: '', date: '', time: '12:00', end_time: '14:00', deadline: '', location_ids: [], short_comment: '',
    content_type: 'PHOTO', document_link: '', result_link: '',
    max_participants: 1, equipment_ids: []
  });


  const [chatModal, setChatModal] = useState({ open: false, eventId: null as number | null });
  const activeChat = useRef<number | null>(null);
  const [chatMessages, setChatMessages] = useState<Comment[]>([]);
  const [newComment, setNewComment] = useState('');

  const [profileModal, setProfileModal] = useState(false);
  const [profileForm, setProfileForm] = useState({ first_name: '', last_name: '', unlink_telegram: false });
  const [changePassOpen, setChangePassOpen] = useState(false);
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const isAdmin = user?.role === 'MAIN_ADMIN';

  const loadData = useCallback(async () => {
    try {
      const params: Record<string, string | number> = viewMode === 'calendar' ? {} : { page, page_size: pageSize };
      if (tab !== 'ALL') {
        params.status = tab;
      }
      const [e, u, eq, loc, rls, m_users] = await Promise.all([
        api.get('events/', { params }),
        api.get('users/me/'),
        api.get('equipment/'),
        api.get('locations/'),
        api.get('event-roles/'),
        api.get('users/', { params: { role: 'MEDIA' } }).catch(error => {
          if (axios.isAxiosError(error) && error.response?.status === 403) return { data: [] };
          throw error;
        })
      ]);
      const eData = e.data as Paginated<DashEvent> | DashEvent[];
      if ('results' in eData) {
        setEvents(eData.results);
        setTotalPages(Math.ceil(eData.count / pageSize));
      } else {
        setEvents(eData);
        setTotalPages(1);
      }
      const me = u.data as AppUser;
      setUser(me);
      const eqData = eq.data as Paginated<Equipment> | Equipment[];
      setEquipment('results' in eqData ? eqData.results : eqData);
      const locData = loc.data as Paginated<ApiLocation> | ApiLocation[];
      setLocations('results' in locData ? locData.results : locData);
      const rlsData = rls.data as Paginated<EventRole> | EventRole[];
      setEventRoles('results' in rlsData ? rlsData.results : rlsData);
      const mUsersData = m_users.data as Paginated<AppUser> | AppUser[];
      setMediaUsers('results' in mUsersData ? mUsersData.results : mUsersData);

      setProfileForm({ first_name: me.first_name || '', last_name: me.last_name || '', unlink_telegram: false });
    } catch { navigate('/login'); } finally { setLoading(false); }
  }, [navigate, page, tab, viewMode]);

  const loadChat = async (id: number): Promise<void> => {
    try {
      const res = await api.get<Comment[]>(`events/${id}/comments/`);
      if (activeChat.current === id) setChatMessages(res.data);
    } catch {
      if (activeChat.current !== id) return;
      setChatMessages([]);
      toast.error('Обсуждение недоступно');
    }
  };

  const openChat = (id: number) => {
    activeChat.current = id;
    setChatMessages([]);
    setNewComment('');
    setChatModal({ open: true, eventId: id });
    void loadChat(id);
  };

  useUpdatesBroker(['event', 'equipment', 'loan'], () => {
    void loadData();
  });

  useUpdatesBroker(['comment'], (log: UpdateLog) => {
    if (chatModal.open && chatModal.eventId !== null && log.extra_data?.event_id === chatModal.eventId) {
      void loadChat(chatModal.eventId);
    }
  });

  useEffect(() => {
    // Defer the async load so no state updates happen synchronously in the effect body.
    void Promise.resolve().then(() => loadData());
  }, [loadData]);

  const handleAction = async (id: number | null, action: string, data?: EventFormPayload) => {
    try {
      if (action === 'delete') { if (!window.confirm("Удалить?")) return; await api.delete(`events/${id}/`); }
      else if (action === 'approve') await api.post(`events/${id}/approve/`);
      else if (action === 'reject') await api.post(`events/${id}/reject/`);
      else if (action === 'save') {
        if (!data) return;
        const payload: EventFormPayload = { ...data, deadline: data?.deadline === '' ? null : data?.deadline ?? null };
        if (payload.document_link) {
          payload.document_link = payload.document_link.trim().split(/\s+/).map((link) => {
            if (!link) return '';
            return /^https?:\/\//i.test(link) ? link : `https://${link}`;
          }).filter(Boolean).join(' ');
        }
        if (payload.result_link) {
          payload.result_link = payload.result_link.trim().split(/\s+/).map((link) => {
            if (!link) return '';
            return /^https?:\/\//i.test(link) ? link : `https://${link}`;
          }).filter(Boolean).join(' ');
        }
        if (id) await api.patch(`events/${id}/`, payload);
        else await api.post('events/', payload);
      }
      toast.success("Готово"); void loadData(); setModal({ open: false, id: null });
    } catch { toast.error("Ошибка операции"); }
  };

  const sendMessage = async () => {
    if (!newComment.trim()) return;
    if (chatModal.eventId === null) return;
    await api.post(`events/${chatModal.eventId}/comments/`, { text: newComment });
    setNewComment(''); void loadChat(chatModal.eventId);
  };

    const handleCreateLocation = async () => {
    try {
      const res = await api.post('locations/', { name: createLocation.name });
      setLocations([...locations, res.data]);
      setForm({...form, location_ids: [...form.location_ids, res.data.id]});
      setCreateLocation({ open: false, name: '' });
      toast.success("Локация создана");
    } catch { toast.error("Ошибка"); }
  };
  
  const handleCreateRole = async () => {
    try {
      const res = await api.post('event-roles/', { name: createRole.name });
      setEventRoles([...eventRoles, res.data]);
      setAssignModal({...assignModal, role_id: res.data.id});
      setCreateRole({ open: false, name: '' });
      toast.success("Роль создана");
    } catch { toast.error("Ошибка"); }
  };
  
  const handleAssignSubmit = async () => {
    try {
      if (!assignModal.user_id) return toast.error("Выберите пользователя");
      await api.post(`events/${assignModal.eventId}/assign_participant/`, {
        user_id: assignModal.user_id,
        role_id: assignModal.role_id || undefined,
        location_id: assignModal.location_id || undefined
      });
      toast.success("Участник назначен");
      setAssignModal({ open: false, eventId: null, user_id: '', role_id: '', location_id: '' });
      loadData();
    } catch { toast.error("Ошибка назначения"); }
  };
  
  const handleRemoveParticipant = async (eventId: number, userId: number) => {
    if (!window.confirm("Снять участника с задачи?")) return;
    try {
      await api.post(`events/${eventId}/remove_participant/`, { user_id: userId });
      toast.success("Участник снят");
      loadData();
    } catch { toast.error("Ошибка"); }
  };

  const handleProfileSave = async () => {
    try {
      if (changePassOpen) {
        if (!oldPassword || !newPassword) {
          toast.error('Заполните все поля пароля');
          return;
        }
        if (newPassword.length < 6) {
          toast.error('Новый пароль должен быть не менее 6 символов');
          return;
        }
        await api.post('users/change_password/', { old_password: oldPassword, new_password: newPassword });
      }
      await api.post('users/me/', profileForm);
      toast.success('Профиль успешно обновлен');
      setProfileModal(false);
      setChangePassOpen(false);
      setOldPassword('');
      setNewPassword('');
      loadData();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Ошибка сохранения'));
    }
  };

  if (loading) return <Box sx={{ display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center' }}><CircularProgress /></Box>;

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', pb: 5 }}>
      <Toaster />


      <Container maxWidth="lg" sx={{ pt: 2 }}>
        <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' }, gap: 2, mb: 4 }}>
          <Typography variant="h4" sx={{ fontWeight: 900 }}>Мероприятия</Typography>
          <Box sx={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: 2, alignItems: 'center' }}>
            <ToggleButtonGroup
              value={viewMode}
              exclusive
              onChange={(_, value) => { if (value) setViewMode(value); }}
              size="small"
              color="primary"
            >
              <ToggleButton value="list" title="Список">
                <ViewListIcon fontSize="small" />
              </ToggleButton>
              <ToggleButton value="calendar" title="Календарь">
                <CalendarIcon fontSize="small" />
              </ToggleButton>
            </ToggleButtonGroup>

            {(isAdmin || user?.role === 'ORGANIZER') && (
              <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>

                <Button variant="outlined" disabled title="В разработке" sx={{ opacity: 0.6 }}>
                  Импорт
                </Button>
                <Button variant="contained" onClick={() => { 
                  setForm({title:'', date:'', time:'12:00', end_time:'14:00', deadline: '', location_ids: [], short_comment: '', content_type:'PHOTO', document_link:'', result_link: '', max_participants: 1, equipment_ids: []}); 
                  setModal({open: true, id: null}); 
                }}>Создать</Button>
              </Stack>
            )}
          </Box>
        </Box>

        <Tabs value={tab} onChange={(_, v) => { setTab(v); setPage(1); }} sx={{ mb: 4 }} variant="scrollable">
          <Tab label="Все" value="ALL" /><Tab label="Новые" value="PENDING" /><Tab label="Открыты" value="OPEN" /><Tab label="В работе" value="IN_PROGRESS" /><Tab label="Готово" value="COMPLETED" />
        </Tabs>

        {viewMode === 'calendar' ? (
          <Box>
            <CalendarView
              events={events}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
            />
            
            <Typography variant="subtitle2" sx={{ fontWeight: 'bold', mb: 2, mt: 3, color: 'text.secondary' }}>
              События на {selectedDate.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })}:
            </Typography>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(3, 1fr)' }, gap: 3 }}>
              {events.filter(e => {
                const d = new Date(selectedDate);
                const y = d.getFullYear();
                const m = String(d.getMonth() + 1).padStart(2, '0');
                const day = String(d.getDate()).padStart(2, '0');
                const dateStr = `${y}-${m}-${day}`;
                return e.date === dateStr;
              }).length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', py: 4, gridColumn: '1 / -1' }}>
                  Нет событий на выбранную дату
                </Typography>
              ) : (
                events.filter(e => {
                  const d = new Date(selectedDate);
                  const y = d.getFullYear();
                  const m = String(d.getMonth() + 1).padStart(2, '0');
                  const day = String(d.getDate()).padStart(2, '0');
                  const dateStr = `${y}-${m}-${day}`;
                  return e.date === dateStr;
                }).map(event => {
                  const statusMap: Record<string, { label: string; color: 'warning' | 'success' | 'info' | 'default' | 'error' }> = {
                    PENDING: { label: 'Ожидание', color: 'warning' },
                    OPEN: { label: 'Свободно', color: 'success' },
                    IN_PROGRESS: { label: 'В работе', color: 'info' },
                    COMPLETED: { label: 'Выполнено', color: 'default' },
                    OVERDUE: { label: 'Просрочено', color: 'error' },
                  };
                  const statusInfo = statusMap[event.status] || { label: event.status, color: 'default' as const };

                  return (
                  <Box key={event.id}>
                    <Card className="event-card spring-card" sx={{ height: '100%', p: { xs: 2, sm: 2.5 }, display: 'flex', flexDirection: 'column', borderTop: 4, borderColor: event.status === 'COMPLETED' ? 'success.main' : (event.status === 'OVERDUE' ? 'error.main' : (event.status === 'PENDING' ? 'warning.main' : 'primary.main')) }}>
                      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                        <Chip label={statusInfo.label} size="small" color={statusInfo.color} sx={{ borderRadius: 2, fontWeight: 600, fontSize: '0.7rem', height: 24 }} />
                        {(isAdmin || (user?.role === 'ORGANIZER' && event.responsible_person?.id === user?.id)) && (
                          <Stack direction="row" spacing={0.5}>
                            <IconButton size="small" onClick={() => {
                              setForm({
                              title: event.title,
                              date: event.date,
                              time: event.time || '12:00',
                              end_time: event.end_time || '',
                              deadline: event.deadline || '',
                              location_ids: event.locations?.map((l) => l.id) || [],
                              short_comment: event.short_comment || '',
                              content_type: event.content_type || 'PHOTO',
                              document_link: event.document_link || '',
                              result_link: event.result_link || '',
                              max_participants: event.max_participants ?? 1,
                              equipment_ids: event.booked_equipment?.map((eq) => eq.id) || []
                            });
                              setModal({open: true, id: event.id});
                            }} sx={{ p: 0.5 }}><EditIcon fontSize="small" /></IconButton>

                            <IconButton size="small" color="error" onClick={() => handleAction(event.id, 'delete')} sx={{ p: 0.5 }}><DeleteIcon fontSize="small" /></IconButton>
                          </Stack>
                        )}
                      </Box>
                      
                      <Typography variant="h6" sx={{ fontWeight: 800, mb: 0.5, fontSize: '1.05rem', lineHeight: 1.3, wordBreak: 'break-word' }}>{event.title}</Typography>
                      <Typography variant="caption" sx={{ display: 'flex', alignItems: 'center', mb: 1, color: 'text.secondary' }}>
                        <TimerIcon sx={{ fontSize: 14, mr: 0.5 }} /> {format(parseISO(event.date), 'dd.MM.yyyy')} в {event.time?.slice(0,5)}{event.end_time ? ` — ${event.end_time.slice(0,5)}` : ''}
                      </Typography>

                      {event.locations && event.locations.length > 0 && (
                        <Typography variant="caption" sx={{ display: 'flex', alignItems: 'center', mb: 1, color: 'text.secondary', pr: 2 }}>
                          <span style={{ marginRight: 4 }}>📍</span> {event.locations.map((l) => l.name).join(', ')}
                        </Typography>
                      )}

                      {event.short_comment && (
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5, fontStyle: 'italic', wordBreak: 'break-word', fontSize: '0.8rem' }}>
                          {event.short_comment}
                        </Typography>
                      )}

                      <Chip label={`👥 ${event.participants_count ?? event.media_participants?.length ?? 0} / ${event.max_participants}`} size="small" variant="outlined" sx={{ height: 24, fontSize: '0.7rem', mb: 1.5 }} />

                      
                      <Box sx={{ display: 'flex', gap: 0.5, mb: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
                        {event.media_participants?.map((p) => {
                          const fullName = `${p.first_name || ''} ${p.last_name || ''}`.trim() || p.username;
                          let title = p.phone_number ? `${fullName} (${p.phone_number})` : fullName;
                          const details: DashParticipantDetails = event.participant_details?.[p.id.toString()] || {};
                          const role = eventRoles.find(r => r.id === details.role_id)?.name;
                          const loc = locations.find(l => l.id === details.location_id)?.name;
                          if (role || loc) title += ` [${role || 'СМИ'}${loc ? ` - ${loc}` : ''}]`;
                          return (
                            <Tooltip key={p.id} title={title}>
                              <Chip
                                avatar={<Avatar sx={{ width: 24, height: 24, fontSize: '0.7rem' }}>{p.username.charAt(0).toUpperCase()}</Avatar>}
                                label={`${fullName}${role ? ` (${role})` : ''}`}
                                size="small"
                                variant="outlined"
                                onDelete={isAdmin ? () => handleRemoveParticipant(event.id, p.id) : undefined}
                                sx={{ height: 26, borderRadius: 13 }}
                              />
                            </Tooltip>
                          );
                        })}
                        {(isAdmin || (user?.role === 'ORGANIZER' && event.responsible_person?.id === user.id)) && mediaUsers.length > 0 && (event.participants_count ?? event.media_participants?.length ?? 0) < (event.max_participants ?? 1) && (
                          <Chip 
                            label="+ СМИ" 
                            size="small" 
                            color="primary" 
                            variant="outlined" 
                            onClick={() => setAssignModal({ open: true, eventId: event.id, user_id: '', role_id: '', location_id: '' })} 
                            sx={{ height: 26, borderRadius: 13, cursor: 'pointer', borderStyle: 'dashed' }} 
                          />
                        )}
                      </Box>


                      {(event.booked_equipment?.length ?? 0) > 0 && (
                        <Box sx={{ mb: 1.5 }}>
                          {event.booked_equipment?.map((eq) => (
                            <Chip key={eq.id} icon={<Inventory2Icon sx={{ fontSize: '12px !important' }}/>} label={eq.name} size="small" sx={{ mr: 0.5, mb: 0.5, fontSize: '0.65rem', height: 22 }} />
                          ))}
                        </Box>
                      )}
                      
                      <Box sx={{ mt: 'auto' }}>
                        <Divider sx={{ mb: 1.5 }} />
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <Typography variant="caption" color="text.disabled" sx={{ fontSize: '0.7rem' }}>
                            Орг: <span style={{ fontWeight: 500 }}>{event.responsible_person?.first_name || event.responsible_person?.username}</span>
                            {event.responsible_person?.phone_number && ` (${event.responsible_person.phone_number})`}
                          </Typography>
                          <Stack direction="row" spacing={0.5}>
                            {event.document_link && (
                              <Tooltip title="ТЗ / Сценарий">
                                <IconButton
                                  size="small"
                                  onClick={() => {
                                    event.document_link?.trim().split(/\s+/).forEach((link: string) => {
                                      if (link) {
                                        const target = /^https?:\/\//i.test(link) ? link : `https://${link}`;
                                        window.open(target, '_blank');
                                      }
                                    });
                                  }}
                                  color="info"
                                  sx={{ p: 0.5 }}
                                >
                                  <DescriptionIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            )}
                            {event.result_link && (
                              <Tooltip title="Результат">
                                <IconButton
                                  size="small"
                                  onClick={() => {
                                    event.result_link?.trim().split(/\s+/).forEach((link: string) => {
                                      if (link) {
                                        const target = /^https?:\/\//i.test(link) ? link : `https://${link}`;
                                        window.open(target, '_blank');
                                      }
                                    });
                                  }}
                                  color="success"
                                  sx={{ p: 0.5 }}
                                >
                                  <LinkIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            )}
                            {event.responsible_person && user?.features?.event_chat && (
                            <IconButton size="small" onClick={() => openChat(event.id)} sx={{ p: 0.5 }}><ChatIcon fontSize="small" /></IconButton>
                          )}
                          </Stack>
                        </Box>

                        {isAdmin && event.status === 'PENDING' && (
                          <Stack direction="row" spacing={1} sx={{ mt: 1.5 }}>
                            <Button size="small" variant="contained" color="success" onClick={() => handleAction(event.id, 'approve')} fullWidth sx={{ borderRadius: 2, textTransform: 'none', fontWeight: 600, py: 0.75, fontSize: '0.8rem' }}>Одобрить</Button>
                            <Button size="small" variant="contained" color="error" onClick={() => handleAction(event.id, 'reject')} fullWidth sx={{ borderRadius: 2, textTransform: 'none', fontWeight: 600, py: 0.75, fontSize: '0.8rem' }}>Отказ</Button>
                          </Stack>
                        )}

                        {isAdmin && (event.status === 'OPEN' || event.status === 'IN_PROGRESS') && !event.media_participants?.some((p) => p.id === user?.id) && (event.participants_count ?? event.media_participants?.length ?? 0) < (event.max_participants ?? 1) && (
                          <Button
                            size="small"
                            variant="contained"
                            color="primary"
                            onClick={async () => {
                              try {
                                await api.post(`events/${event.id}/take_task/`, { equipment_ids: [] });
                                toast.success("Вы успешно записались на мероприятие!");
                                loadData();
                              } catch {
                                toast.error("Не удалось записаться");
                              }
                            }}
                            fullWidth
                            sx={{ mt: 1.5, borderRadius: 2, textTransform: 'none', fontWeight: 600, py: 0.75, fontSize: '0.8rem' }}
                          >
                            Пойти на мероприятие
                          </Button>
                        )}
                      </Box>
                    </Card>
                  </Box>
                  );
                })
              )}
            </Box>
          </Box>
        ) : (
          <>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(3, 1fr)' }, gap: 3 }}>
              {events.map(event => {
                const statusMap: Record<string, { label: string; color: 'warning' | 'success' | 'info' | 'default' | 'error' }> = {
                  PENDING: { label: 'Ожидание', color: 'warning' },
                  OPEN: { label: 'Свободно', color: 'success' },
                  IN_PROGRESS: { label: 'В работе', color: 'info' },
                  COMPLETED: { label: 'Выполнено', color: 'default' },
                  OVERDUE: { label: 'Просрочено', color: 'error' },
                };
                const statusInfo = statusMap[event.status] || { label: event.status, color: 'default' as const };

                return (
                <Box key={event.id}>
                  <Card className="event-card spring-card" sx={{ height: '100%', p: { xs: 2, sm: 2.5 }, display: 'flex', flexDirection: 'column', borderTop: 4, borderColor: event.status === 'COMPLETED' ? 'success.main' : (event.status === 'OVERDUE' ? 'error.main' : (event.status === 'PENDING' ? 'warning.main' : 'primary.main')) }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                      <Chip label={statusInfo.label} size="small" color={statusInfo.color} sx={{ borderRadius: 2, fontWeight: 600, fontSize: '0.7rem', height: 24 }} />
                      {(isAdmin || (user?.role === 'ORGANIZER' && event.responsible_person?.id === user?.id)) && (
                        <Stack direction="row" spacing={0.5}>
                          <IconButton size="small" onClick={() => {
                            setForm({
                              title: event.title,
                              date: event.date,
                              time: event.time || '12:00',
                              end_time: event.end_time || '',
                              deadline: event.deadline || '',
                              location_ids: event.locations?.map((l) => l.id) || [],
                              short_comment: event.short_comment || '',
                              content_type: event.content_type || 'PHOTO',
                              document_link: event.document_link || '',
                              result_link: event.result_link || '',
                              max_participants: event.max_participants ?? 1,
                              equipment_ids: event.booked_equipment?.map((eq) => eq.id) || []
                            });
                            setModal({open: true, id: event.id});
                          }} sx={{ p: 0.5 }}><EditIcon fontSize="small" /></IconButton>

                          <IconButton size="small" color="error" onClick={() => handleAction(event.id, 'delete')} sx={{ p: 0.5 }}><DeleteIcon fontSize="small" /></IconButton>
                        </Stack>
                      )}
                    </Box>
                    
                    <Typography variant="h6" sx={{ fontWeight: 800, mb: 0.5, fontSize: '1.05rem', lineHeight: 1.3, wordBreak: 'break-word' }}>{event.title}</Typography>
                    <Typography variant="caption" sx={{ display: 'flex', alignItems: 'center', mb: 1, color: 'text.secondary' }}>
                      <TimerIcon sx={{ fontSize: 14, mr: 0.5 }} /> {format(parseISO(event.date), 'dd.MM.yyyy')} в {event.time?.slice(0,5)}{event.end_time ? ` — ${event.end_time.slice(0,5)}` : ''}
                    </Typography>

                    {event.locations && event.locations.length > 0 && (
                      <Typography variant="caption" sx={{ display: 'flex', alignItems: 'center', mb: 1, color: 'text.secondary', pr: 2 }}>
                        <span style={{ marginRight: 4 }}>📍</span> {event.locations.map((l) => l.name).join(', ')}
                      </Typography>
                    )}

                    {event.short_comment && (
                      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5, fontStyle: 'italic', wordBreak: 'break-word', fontSize: '0.8rem' }}>
                        {event.short_comment}
                      </Typography>
                    )}

                    <Chip label={`👥 ${event.participants_count ?? event.media_participants?.length ?? 0} / ${event.max_participants}`} size="small" variant="outlined" sx={{ height: 24, fontSize: '0.7rem', mb: 1.5 }} />

                    
                      <Box sx={{ display: 'flex', gap: 0.5, mb: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
                        {event.media_participants?.map((p) => {
                          const fullName = `${p.first_name || ''} ${p.last_name || ''}`.trim() || p.username;
                          let title = p.phone_number ? `${fullName} (${p.phone_number})` : fullName;
                          const details: DashParticipantDetails = event.participant_details?.[p.id.toString()] || {};
                          const role = eventRoles.find(r => r.id === details.role_id)?.name;
                          const loc = locations.find(l => l.id === details.location_id)?.name;
                          if (role || loc) title += ` [${role || 'СМИ'}${loc ? ` - ${loc}` : ''}]`;
                          return (
                            <Tooltip key={p.id} title={title}>
                              <Chip
                                avatar={<Avatar sx={{ width: 24, height: 24, fontSize: '0.7rem' }}>{p.username.charAt(0).toUpperCase()}</Avatar>}
                                label={`${fullName}${role ? ` (${role})` : ''}`}
                                size="small"
                                variant="outlined"
                                onDelete={isAdmin ? () => handleRemoveParticipant(event.id, p.id) : undefined}
                                sx={{ height: 26, borderRadius: 13 }}
                              />
                            </Tooltip>
                          );
                        })}
                        {(isAdmin || (user?.role === 'ORGANIZER' && event.responsible_person?.id === user.id)) && mediaUsers.length > 0 && (event.participants_count ?? event.media_participants?.length ?? 0) < (event.max_participants ?? 1) && (
                          <Chip 
                            label="+ СМИ" 
                            size="small" 
                            color="primary" 
                            variant="outlined" 
                            onClick={() => setAssignModal({ open: true, eventId: event.id, user_id: '', role_id: '', location_id: '' })} 
                            sx={{ height: 26, borderRadius: 13, cursor: 'pointer', borderStyle: 'dashed' }} 
                          />
                        )}
                      </Box>


                    {(event.booked_equipment?.length ?? 0) > 0 && (
                      <Box sx={{ mb: 1.5 }}>
                        {event.booked_equipment?.map((eq) => (
                          <Chip key={eq.id} icon={<Inventory2Icon sx={{ fontSize: '12px !important' }}/>} label={eq.name} size="small" sx={{ mr: 0.5, mb: 0.5, fontSize: '0.65rem', height: 22 }} />
                        ))}
                      </Box>
                    )}
                    
                    <Box sx={{ mt: 'auto' }}>
                      <Divider sx={{ mb: 1.5 }} />
                      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Typography variant="caption" color="text.disabled" sx={{ fontSize: '0.7rem' }}>
                          Орг: <span style={{ fontWeight: 500 }}>{event.responsible_person?.first_name || event.responsible_person?.username}</span>
                          {event.responsible_person?.phone_number && ` (${event.responsible_person.phone_number})`}
                        </Typography>
                        <Stack direction="row" spacing={0.5}>
                          {event.document_link && (
                            <Tooltip title="ТЗ / Сценарий">
                              <IconButton
                                size="small"
                                onClick={() => {
                                  event.document_link?.trim().split(/\s+/).forEach((link: string) => {
                                    if (link) {
                                      const target = /^https?:\/\//i.test(link) ? link : `https://${link}`;
                                      window.open(target, '_blank');
                                    }
                                  });
                                }}
                                color="info"
                                sx={{ p: 0.5 }}
                              >
                                <DescriptionIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          )}
                          {event.result_link && (
                            <Tooltip title="Результат">
                              <IconButton
                                size="small"
                                onClick={() => {
                                  event.result_link?.trim().split(/\s+/).forEach((link: string) => {
                                    if (link) {
                                      const target = /^https?:\/\//i.test(link) ? link : `https://${link}`;
                                      window.open(target, '_blank');
                                    }
                                  });
                                }}
                                color="success"
                                sx={{ p: 0.5 }}
                              >
                                <LinkIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          )}
                          {event.responsible_person && user?.features?.event_chat && (
                            <IconButton size="small" onClick={() => openChat(event.id)} sx={{ p: 0.5 }}><ChatIcon fontSize="small" /></IconButton>
                          )}
                        </Stack>
                      </Box>

                      {isAdmin && (event.status === 'OPEN' || event.status === 'IN_PROGRESS') && !event.media_participants?.some((p) => p.id === user?.id) && (event.participants_count ?? event.media_participants?.length ?? 0) < (event.max_participants ?? 1) && (
                        <Button
                          size="small"
                          variant="contained"
                          color="primary"
                          onClick={async () => {
                            try {
                              await api.post(`events/${event.id}/take_task/`);
                              toast.success("Вы записались на мероприятие");
                              loadData();
                            } catch (err: unknown) {
                              toast.error(getErrorMessage(err, "Ошибка записи"));
                            }
                          }}
                          fullWidth
                          sx={{ mt: 1.5, borderRadius: 2, textTransform: 'none', fontWeight: 600, py: 0.75, fontSize: '0.8rem' }}
                        >
                          Пойти на мероприятие
                        </Button>
                      )}

                      {isAdmin && event.status === 'PENDING' && (
                        <Stack direction="row" spacing={1} sx={{ mt: 1.5 }}>
                          <Button size="small" variant="contained" color="success" onClick={() => handleAction(event.id, 'approve')} fullWidth sx={{ borderRadius: 2, textTransform: 'none', fontWeight: 600, py: 0.75, fontSize: '0.8rem' }}>Одобрить</Button>
                          <Button size="small" variant="contained" color="error" onClick={() => handleAction(event.id, 'reject')} fullWidth sx={{ borderRadius: 2, textTransform: 'none', fontWeight: 600, py: 0.75, fontSize: '0.8rem' }}>Отказ</Button>
                        </Stack>
                      )}
                    </Box>
                  </Card>
                </Box>
                );
              })}
            </Box>
            {totalPages > 1 && (
              <Box sx={{ display: 'flex', justifyContent: 'center', mt: 4 }}>
                <Pagination 
                  count={totalPages} 
                  page={page} 
                  onChange={(_, p) => setPage(p)} 
                  color="primary" 
                  size="large"
                />
              </Box>
            )}
          </>
        )}
      </Container>

      {/* МОДАЛКА РЕДАКТИРОВАНИЯ - ТУТ ВСЕ ПОЛЯ */}
      <Dialog open={modal.open} onClose={() => setModal({open: false, id: null})} fullWidth maxWidth="sm" sx={{ '& .MuiDialog-paper': { borderRadius: '24px' } }}>
        <DialogTitle sx={{ fontWeight: 900 }}>{modal.id ? 'Редактирование задачи' : 'Новая задача'}</DialogTitle>
        <DialogContent dividers>
          <TextField fullWidth label="Название" margin="dense" value={form.title} onChange={e => setForm({...form, title: e.target.value})} />
          <TextField fullWidth label="Краткий комментарий" margin="dense" value={form.short_comment} onChange={e => setForm({...form, short_comment: e.target.value})} helperText="Кратко для карточки мероприятия" />
          <Stack direction="row" spacing={2} sx={{ mt: 1 }}>
            <TextField fullWidth type="date" label="Дата" slotProps={{ inputLabel: { shrink: true } }} value={form.date} onChange={e => setForm({...form, date: e.target.value})} />
            <TextField fullWidth type="time" label="Время начала" slotProps={{ inputLabel: { shrink: true } }} value={form.time} onChange={e => setForm({...form, time: e.target.value})} />
            <TextField fullWidth type="time" label="Время окончания" slotProps={{ inputLabel: { shrink: true } }} value={form.end_time || ''} onChange={e => setForm({...form, end_time: e.target.value})} />
          </Stack>

          <FormControl fullWidth sx={{ mt: 2, mb: 1 }}>
            <InputLabel>Локации</InputLabel>
                        <Select
              multiple
              value={form.location_ids}
              onChange={(e) => {
                const values = e.target.value as number[];
                if (values.includes(-1)) {
                  setCreateLocation({ open: true, name: '' });
                } else {
                  setForm({...form, location_ids: values});
                }
              }}
              input={<OutlinedInput label="Локации" />}
              renderValue={(selected) => (
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                  {selected.map((value: number) => (
                    <Chip key={value} label={locations.find(loc => loc.id === value)?.name || value} size="small" />
                  ))}
                </Box>
              )}
            >
              <MenuItem value="CREATE_NEW" sx={{ color: 'primary.main', fontWeight: 'bold' }}>+ Создать новую</MenuItem>
              {locations.map((loc) => (
                <MenuItem key={loc.id} value={loc.id}>{loc.name}</MenuItem>
              ))}
            </Select>
          </FormControl>
          
          <FormControl fullWidth sx={{ mt: 1 }}>
            <InputLabel>Тип контента</InputLabel>
            <Select value={form.content_type} label="Тип контента" onChange={e => setForm({...form, content_type: e.target.value})}>
              <MenuItem value="PHOTO">Фото</MenuItem><MenuItem value="VIDEO">Видео</MenuItem><MenuItem value="ALL">Всё вместе</MenuItem>
            </Select>
          </FormControl>

          <TextField fullWidth type="number" label="Макс. участников" value={form.max_participants} onChange={e => setForm({...form, max_participants: parseInt(e.target.value)})} sx={{ mt: 2 }} />

          <Accordion sx={{ mt: 2, boxShadow: 'none', '&:before': { display: 'none' }, border: '1px solid', borderColor: 'divider', borderRadius: 2 }}>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Typography sx={{ fontWeight: 'bold' }}>Дополнительные параметры</Typography>
            </AccordionSummary>
            <AccordionDetails sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <TextField fullWidth type="datetime-local" label="Дедлайн сдачи (по умолчанию +7 дней)" slotProps={{ inputLabel: { shrink: true } }} value={form.deadline} onChange={e => setForm({...form, deadline: e.target.value})} />
              
              <FormControl fullWidth>
                <InputLabel>Необходимая техника</InputLabel>
                <Select
                  multiple
                  value={form.equipment_ids}
                  onChange={(e) => setForm({...form, equipment_ids: e.target.value as number[]})}
                  input={<OutlinedInput label="Необходимая техника" />}
                  renderValue={(selected) => (
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                      {selected.map((value: number) => (
                        <Chip key={value} label={equipment.find(eq => eq.id === value)?.name || value} size="small" />
                      ))}
                    </Box>
                  )}
                >
                  {equipment.map((eq) => (
                    <MenuItem key={eq.id} value={eq.id}>{eq.name}</MenuItem>
                  ))}
                </Select>
              </FormControl>

              <TextField fullWidth label="Ссылка на ТЗ / Сценарий" value={form.document_link} onChange={e => setForm({...form, document_link: e.target.value})} />
              <TextField fullWidth label="Ссылка на результат (облако)" value={form.result_link} onChange={e => setForm({...form, result_link: e.target.value})} />
            </AccordionDetails>
          </Accordion>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setModal({open: false, id: null})}>Отмена</Button>
          <Button variant="contained" onClick={() => handleAction(modal.id, 'save', form)}>Сохранить</Button>
        </DialogActions>
      </Dialog>

      {/* ОСТАЛЬНЫЕ МОДАЛКИ (ЧАТ И ПРОФИЛЬ) БЕЗ ИЗМЕНЕНИЙ */}
      <Dialog open={chatModal.open} onClose={() => { activeChat.current = null; setChatModal({open: false, eventId: null}); }} fullWidth maxWidth="sm" sx={{ '& .MuiDialog-paper': { borderRadius: '24px' } }}>
        <DialogTitle sx={{ fontWeight: 900 }}>Чат мероприятия</DialogTitle>
        <DialogContent dividers>
          <Box sx={{ height: 350, overflowY: 'auto', p: 1, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            {chatMessages.map(msg => (
              <Box key={msg.id} sx={{ alignSelf: msg.author?.username === user?.username ? 'flex-end' : 'flex-start', maxWidth: '85%' }}>
                <Typography variant="caption" sx={{ ml: 1, color: 'text.secondary' }}>{msg.author?.first_name || msg.author?.username}</Typography>
                <Paper elevation={1} sx={{ p: 1.5, borderRadius: 2, bgcolor: msg.author?.username === user?.username ? 'primary.main' : 'background.paper', color: msg.author?.username === user?.username ? 'white' : 'text.primary' }}>
                  <Typography variant="body2">{msg.text}</Typography>
                </Paper>
              </Box>
            ))}
          </Box>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <TextField fullWidth size="small" placeholder="Написать сообщение..." value={newComment} onChange={e => setNewComment(e.target.value)} onKeyPress={e => e.key === 'Enter' && sendMessage()} />
          <IconButton color="primary" onClick={sendMessage}><SendIcon/></IconButton>
        </DialogActions>
      </Dialog>

      {/* МОДАЛКА ПРОФИЛЯ С ВОЗМОЖНОСТЬЮ СМЕНЫ ПАРОЛЯ */}
      <Dialog open={profileModal} onClose={() => setProfileModal(false)} fullWidth maxWidth="xs" sx={{ '& .MuiDialog-paper': { borderRadius: '24px' } }}>
        <DialogTitle sx={{ fontWeight: 900 }}>Мой профиль</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField fullWidth label="Имя" value={profileForm.first_name} onChange={e => setProfileForm({...profileForm, first_name: e.target.value})} />
            <TextField fullWidth label="Фамилия" value={profileForm.last_name} onChange={e => setProfileForm({...profileForm, last_name: e.target.value})} />
            {user?.telegram_id && (
              <FormControlLabel
                control={<Checkbox checked={profileForm.unlink_telegram} onChange={e => setProfileForm({...profileForm, unlink_telegram: e.target.checked})} />}
                label="Отвязать Telegram при сохранении. Для следующего входа понадобится пароль."
              />
            )}
            <Link href="/privacy" target="_blank" rel="noopener noreferrer">Обработка персональных данных</Link>

            <Button
              variant="text"
              onClick={() => setChangePassOpen(!changePassOpen)}
              sx={{ alignSelf: 'flex-start', textTransform: 'none' }}
            >
              {changePassOpen ? '❌ Отменить смену пароля' : '🔑 Сменить пароль'}
            </Button>

            {changePassOpen && (
              <Stack spacing={2} sx={{ p: 2, bgcolor: 'action.hover', borderRadius: 2 }}>
                <TextField fullWidth type="password" size="small" label="Текущий пароль" value={oldPassword} onChange={e => setOldPassword(e.target.value)} />
                <TextField fullWidth type="password" size="small" label="Новый пароль" value={newPassword} onChange={e => setNewPassword(e.target.value)} helperText="Минимум 6 символов" />
              </Stack>
            )}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setProfileModal(false)}>Отмена</Button>
          <Button variant="contained" onClick={handleProfileSave}>Сохранить</Button>
        </DialogActions>
      </Dialog>

      {/* МОДАЛКА НАЗНАЧЕНИЯ */}
      <Dialog open={assignModal.open} onClose={() => setAssignModal({...assignModal, open: false})} fullWidth maxWidth="xs" sx={{ '& .MuiDialog-paper': { borderRadius: '24px' } }}>
        <DialogTitle sx={{ fontWeight: 900 }}>Назначить СМИ</DialogTitle>
        <DialogContent dividers>
          <FormControl fullWidth margin="dense">
            <InputLabel>Сотрудник</InputLabel>
            <Select value={assignModal.user_id} label="Сотрудник" onChange={e => setAssignModal({...assignModal, user_id: e.target.value as string | number})}>
              {mediaUsers.map(u => <MenuItem key={u.id} value={u.id}>{u.first_name || u.username} {u.last_name}</MenuItem>)}
            </Select>
          </FormControl>
          <FormControl fullWidth margin="dense">
            <InputLabel>Роль</InputLabel>
            <Select 
              value={assignModal.role_id} 
              label="Роль" 
              onChange={e => {
                if (e.target.value === 'CREATE_NEW') setCreateRole({ open: true, name: '' });
                else setAssignModal({...assignModal, role_id: e.target.value as string | number});
              }}
            >
              <MenuItem value=""><em>Не назначена</em></MenuItem>
              <MenuItem value="CREATE_NEW" sx={{ color: 'primary.main', fontWeight: 'bold' }}>+ Создать новую</MenuItem>
              {eventRoles.map(r => <MenuItem key={r.id} value={r.id}>{r.name}</MenuItem>)}
            </Select>
          </FormControl>
          <FormControl fullWidth margin="dense">
            <InputLabel>Локация</InputLabel>
            <Select 
              value={assignModal.location_id} 
              label="Локация" 
              onChange={e => {
                if (e.target.value === 'CREATE_NEW') setCreateLocation({ open: true, name: '' });
                else setAssignModal({...assignModal, location_id: e.target.value as string | number});
              }}
            >
              <MenuItem value=""><em>Любая</em></MenuItem>
              <MenuItem value="CREATE_NEW" sx={{ color: 'primary.main', fontWeight: 'bold' }}>+ Создать новую</MenuItem>
              {locations.map(l => <MenuItem key={l.id} value={l.id}>{l.name}</MenuItem>)}
            </Select>
          </FormControl>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setAssignModal({...assignModal, open: false})}>Отмена</Button>
          <Button variant="contained" onClick={handleAssignSubmit}>Назначить</Button>
        </DialogActions>
      </Dialog>
      
      {/* Создание локации */}
      <Dialog open={createLocation.open} onClose={() => setCreateLocation({...createLocation, open: false})}>
        <DialogTitle>Новая локация</DialogTitle>
        <DialogContent><TextField autoFocus margin="dense" label="Название" fullWidth value={createLocation.name} onChange={e => setCreateLocation({...createLocation, name: e.target.value})} /></DialogContent>
        <DialogActions><Button onClick={() => setCreateLocation({...createLocation, open: false})}>Отмена</Button><Button onClick={handleCreateLocation}>Создать</Button></DialogActions>
      </Dialog>
      
      {/* Создание роли */}
      <Dialog open={createRole.open} onClose={() => setCreateRole({...createRole, open: false})}>
        <DialogTitle>Новая роль</DialogTitle>
        <DialogContent><TextField autoFocus margin="dense" label="Название" fullWidth value={createRole.name} onChange={e => setCreateRole({...createRole, name: e.target.value})} /></DialogContent>
        <DialogActions><Button onClick={() => setCreateRole({...createRole, open: false})}>Отмена</Button><Button onClick={handleCreateRole}>Создать</Button></DialogActions>
      </Dialog>
    </Box>
  );
};

export default Dashboard;