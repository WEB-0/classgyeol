declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    BUCKET?: R2Bucket;
    GOOGLE_CLIENT_ID?: string;
    TEACHER_EMAILS?: string;
    TEACHER_SIGNUP_MODE?: string;
    APP_ORIGIN?: string;
    OPENAI_API_KEY?: string;
    CHAT_MODEL?: string;
    SUMMARY_MODEL?: string;
    TTS_MODEL?: string;
    STT_MODEL?: string;
    VOICE?: string;
    AI_STUDENT_ENABLED?: string;
    AI_GLOBAL_DAILY_LIMIT?: string;
    BACKUP_RETENTION_DAYS?: string;
    BACKUP_MODE?: string;
  }
}
