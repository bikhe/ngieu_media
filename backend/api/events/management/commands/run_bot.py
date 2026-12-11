import asyncio
from django.core.management.base import BaseCommand
from django.conf import settings
from aiogram import Bot, Dispatcher, types
from aiogram.filters import CommandStart
from aiogram.utils.keyboard import InlineKeyboardBuilder

class Command(BaseCommand):
    help = 'Runs the Telegram Bot using aiogram'

    def handle(self, *args, **options):
        if not settings.ENABLE_TELEGRAM_BOT:
            self.stdout.write('Telegram disabled')
            return
        token = getattr(settings, 'TELEGRAM_BOT_TOKEN', None)
        if not token:
            self.stderr.write("Error: TELEGRAM_BOT_TOKEN is not set.")
            raise SystemExit(1)

        self.stdout.write(f"Starting Telegram Bot...")
        try:
            asyncio.run(self.main(token))
        except KeyboardInterrupt:
            self.stdout.write("Bot stopped.")

    async def main(self, token: str):
        bot = Bot(token=token)
        dp = Dispatcher()

        webapp_url = getattr(settings, 'TELEGRAM_WEBAPP_URL', 'https://admin.pivas.su')

        # Configure permanent chat Menu Button (at bottom-left of Telegram chat)
        if webapp_url.startswith('https://'):
            try:
                await bot.set_chat_menu_button(
                    menu_button=types.MenuButtonWebApp(
                        text="🚀 Открыть Биржу",
                        web_app=types.WebAppInfo(url=webapp_url)
                    )
                )
                self.stdout.write(f"Telegram WebApp Menu Button configured to: {webapp_url}")
            except Exception:
                self.stderr.write(f"Warning: Could not set Telegram WebApp Menu Button")

        @dp.message(CommandStart(), lambda message: message.chat.type == 'private')
        async def cmd_start(message: types.Message):
            current_webapp_url = getattr(settings, 'TELEGRAM_WEBAPP_URL', 'https://admin.pivas.su')
            
            # Build inline keyboard (Telegram Web Apps require HTTPS)
            builder = InlineKeyboardBuilder()
            if current_webapp_url.startswith('https://'):
                builder.button(
                    text="🚀 Открыть Биржу СМИ",
                    web_app=types.WebAppInfo(url=current_webapp_url)
                )
            else:
                builder.button(
                    text="🚀 Открыть Биржу СМИ",
                    url=current_webapp_url
                )
            markup = builder.as_markup()

            text = "Откройте Media Events для входа. Не отправляйте пароли и коды в чат."

            try:
                await message.answer(text, reply_markup=markup, parse_mode="HTML")
            except Exception:
                self.stderr.write(f"Error sending start message with markup")
                # Если URL-кнопки невалиден для Telegram (например http://localhost)
                text += "\n\n<i>⚠️ Кнопка недоступна: проверьте, что TELEGRAM_WEBAPP_URL начинается с https://</i>"
                await message.answer(text, parse_mode="HTML")

        # Start polling
        await dp.start_polling(bot)
