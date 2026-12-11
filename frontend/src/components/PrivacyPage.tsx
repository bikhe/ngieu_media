import { useEffect, useState } from 'react';
import { Alert, Container, Link, Stack, Typography } from '@mui/material';
import { apiService, type PublicConfig } from '../services/api';

export default function PrivacyPage() {
  const [config, setConfig] = useState<PublicConfig>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    apiService.publicConfig().then(setConfig).catch(() => setFailed(true));
  }, []);

  return (
    <Container maxWidth="sm" sx={{ py: 4, minHeight: '100dvh', color: 'text.primary', bgcolor: 'background.paper', overflowWrap: 'anywhere' }}>
      <Stack spacing={2}>
        <Link href="/login">Media Events</Link>
        <Typography variant="h4" component="h1">Обработка персональных данных</Typography>
        {failed && <Alert severity="warning">Не удалось загрузить сведения оператора.</Alert>}
        {config?.operator && <Typography>Оператор — {config.operator}</Typography>}
        {config?.policy_url && (
          <Link href={config.policy_url} rel="noreferrer">Политика обработки персональных данных</Link>
        )}
        {config && (!config.operator || !config.contact || !config.policy_url) && (
          <Alert severity="warning">Оператор ещё не опубликовал все сведения. До их уточнения используйте только тестовые данные.</Alert>
        )}
        <Typography variant="h6" component="h2">Какие данные использует сервис</Typography>
        <Typography>Для входа по приглашению нужны логин и пароль. Сервис хранит хеш пароля. Профиль может содержать имя, фамилию, телефон, роль и навыки. Для сеанса и защиты запросов используются cookie. Настройки оформления остаются в браузере.</Typography>
        <Typography>Для организации съёмок сервис хранит назначения, расписание, место, сообщения, ссылки и историю выдачи техники. Название съёмки и место могут видеть другие исполнители. Не указывайте в них личные контакты и закрытые ссылки.</Typography>
        <Typography>Для доступа к обсуждениям и материалам проверяется участие в съёмке или право администратора. Администраторам доступны учётные записи, отчёты и показатели работы. Действия в API регистрируются в служебном журнале.</Typography>
        {config?.telegram_enabled && (
          <Typography>При выборе входа через Telegram сервис проверяет данные запуска. При регистрации сохраняются идентификатор Telegram, имя и фамилия при наличии. Для отправки уведомлений в Telegram передаются идентификатор чата и нейтральное сообщение. Отвязать аккаунт можно в профиле.</Typography>
        )}
        <Typography variant="h6" component="h2">Обращения</Typography>
        <Typography>Запросить доступ к своим данным, их исправление, прекращение обработки или отзыв согласия можно у оператора. Не отправляйте пароли и коды входа.</Typography>
        {config?.contact && <Typography>Контакт для обращений — {config.contact}</Typography>}
      </Stack>
    </Container>
  );
}
