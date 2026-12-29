"""Settings read from the project's .env file. Nothing here is hard-coded per machine."""
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")

    NVIDIA_API_KEY: str = ""
    # Sign-in (app/auth.py). Empty LOGIN_EMAIL = no sign-in, for local work. The password is stored only as a
    # salted PBKDF2 hash: set it with `make password`, never in code.
    LOGIN_EMAIL: str = ""
    LOGIN_PASSWORD_HASH: str = ""
    SESSION_SECRET: str = ""        # signs the session cookie; random per start when empty
    SESSION_DAYS: int = 7
    COOKIE_SECURE: bool = False     # true when the site is served over https
    # The site's address when the frontend is on another domain (Vercel), so its live stream may reach this
    # backend directly. Comma-separated; empty = same domain only.
    FRONTEND_ORIGINS: str = ""
    LLM_BASE_URL: str = "https://integrate.api.nvidia.com/v1"
    LLM_MODEL: str = "nvidia/nemotron-3-ultra-550b-a55b"
    LLM_MODEL_FAST: str = "nvidia/nemotron-3-ultra-550b-a55b"
    EMBED_MODEL: str = "nvidia/nv-embedqa-e5-v5"
    # "off" asks reasoning models such as Nemotron to answer without thinking first; "" sends no switch.
    LLM_THINKING: str = "off"
    IMAGE_URL: str = "https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-schnell"
    RATE_LIMIT_RPM: int = 30
    DATABASE_URL: str = f"sqlite+aiosqlite:///{ROOT / 'storage' / 'startupos.db'}"
    DEMO_MODE: bool = False
    # Seconds between Boardroom entries when the agents use templates, so the room still feels live.
    TEMPLATE_DELAY_S: float = 1.6
    STORAGE_DIR: Path = ROOT / "storage"
    KNOWLEDGE_DIR: Path = ROOT / "knowledge"
    PROMPTS_FILE: Path = ROOT / "AGENT_PROMPTS.md"

    # "CEO calls you" (CALL_FEATURE.md). browser = free in-app call; bolna = real phone call through Bolna.
    VOICE_PROVIDER: str = "browser"
    BOLNA_API_KEY: str = ""
    BOLNA_AGENT_ID: str = ""
    BOLNA_BASE_URL: str = "https://api.bolna.ai"
    CALL_AFTER_MINUTES: float = 5
    CALL_COOLDOWN_MINUTES: float = 30
    CALL_QUIET_HOURS: str = "21:30-08:00"
    CALL_TIMEZONE: str = "Asia/Kolkata"  # quiet hours and "Don't call today" use the founder's clock
    CALL_WATCH_INTERVAL_S: float = 30

    # Email (Resend). The key is only ever sent in the Authorization header, never logged.
    RESEND_API_KEY: str = ""
    RESEND_FROM: str = "OneFold <onboarding@resend.dev>"
    RESEND_BASE_URL: str = "https://api.resend.com"
    APP_URL: str = "http://localhost:5173"  # links in emails open the document here

    # Tool calling (docs/tools.md). Tool rounds use LLM_MODEL; if its tool calls fail, LLM_MODEL_TOOLS; then a JSON action format.
    TOOLS_ENABLED: bool = True
    LLM_MODEL_TOOLS: str = "nvidia/nemotron-3-ultra-550b-a55b"
    TOOL_MAX_ROUNDS: int = 4
    TOOL_MAX_CALLS: int = 8

    # Firecrawl: live official sources for Legal and Scheme matcher; web_search for Planner and Marketing.
    # The key is only passed to the SDK, never logged. Credits are guarded in the database (tools/official.py).
    FIRECRAWL_API_KEY: str = ""
    FIRECRAWL_DAY_CREDITS: int = 30
    FIRECRAWL_MONTH_CREDITS: int = 800
    WEB_DAY_CREDITS: int = 10      # web_search's own cap, inside the overall one, so official lookups keep credits
    WEB_MONTH_CREDITS: int = 200
    PAGE_CACHE_DAYS: int = 30      # a fetched official page is reused for this long
    SOURCE_STALE_DAYS: int = 90    # a saved source older than this is looked up again

    @property
    def firecrawl_ready(self) -> bool:
        key = self.FIRECRAWL_API_KEY.strip()
        return key.startswith("fc-") and not self.DEMO_MODE

    @property
    def bolna_ready(self) -> bool:
        return bool(self.BOLNA_API_KEY.strip() and self.BOLNA_AGENT_ID.strip())

    @property
    def auth_enabled(self) -> bool:
        return bool(self.LOGIN_EMAIL.strip() and self.LOGIN_PASSWORD_HASH.strip())

    @property
    def ai_enabled(self) -> bool:
        """True when agents should call NVIDIA. Demo mode replays saved answers, so it counts too."""
        key = self.NVIDIA_API_KEY.strip()
        return self.DEMO_MODE or (key.startswith("nvapi-") and "xxxx" not in key)


settings = Settings()
