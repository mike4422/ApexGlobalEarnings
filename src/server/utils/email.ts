import nodemailer, { SendMailOptions } from "nodemailer";
import { env } from "../config/env";

export type SendMailResult = {
  success: boolean;
  messageId?: string;
  error?: string;
};

function isSmtpConfigured() {
  return Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
}

export async function sendMail(
  options: SendMailOptions
): Promise<SendMailResult> {
  try {
    if (!isSmtpConfigured()) {
      console.warn("[MAIL] SMTP is not configured.");
      return {
        success: false,
        error: "SMTP is not configured",
      };
    }

    const transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: Number(env.SMTP_PORT || 587),
      secure:
        String(process.env.SMTP_SECURE || "").toLowerCase() === "true" ||
        Number(env.SMTP_PORT) === 465,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
    });

    const info = await transporter.sendMail({
      from: env.SMTP_FROM,
      ...options,
    });

    if (process.env.NODE_ENV !== "production") {
      console.log("[MAIL] sent:", info.messageId);
    }

    return {
      success: true,
      messageId: info.messageId,
    };
  } catch (error: any) {
    console.error("[MAIL] Failed to send email:", error);

    return {
      success: false,
      error: error?.message || "Unknown email error",
    };
  }
}