const rawOrigins =
    process.env.CORS_ORIGINS ||
    "http://localhost:3000,https://apexglobalearnings.com";

export const env = {
    PORT: process.env.PORT || "3000",

    DATABASE_URL: process.env.SUPABASE_DATABASE_URL!,
    SUPABASE_DATABASE_URL: process.env.SUPABASE_DATABASE_URL!,
    SUPABASE_DIRECT_URL: process.env.SUPABASE_DIRECT_URL!,

    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL!,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY!,

    JWT_SECRET: process.env.JWT_SECRET!,

    CORS_ORIGINS: rawOrigins
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),

    TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY || "",

    SMTP_HOST: process.env.SMTP_HOST || "",
    SMTP_PORT: process.env.SMTP_PORT || "587",
    SMTP_USER: process.env.SMTP_USER || "",
    SMTP_PASS: process.env.SMTP_PASS || "",
    SMTP_FROM:
        process.env.SMTP_FROM ||
        "ApexGlobalEarnings <no-reply@apexglobalearnings.com>",

    CLIENT_URL:
        process.env.CLIENT_URL ||
        process.env.NEXT_PUBLIC_APP_URL ||
        (process.env.VERCEL_URL
            ? `https://${process.env.VERCEL_URL}`
            : "http://localhost:3000"),

    ADMIN_EMAIL: process.env.ADMIN_EMAIL || "",
};