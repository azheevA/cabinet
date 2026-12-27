export const SESSION_COOKIE_NAME = process.env.NODE_ENV === "production"
  ? "__Host-buyer_cabinet_session"
  : "buyer_cabinet_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
export const INVITATION_TTL_HOURS = 48;
export const PASSWORD_RESET_TTL_MINUTES = 30;
export const LOGIN_RATE_WINDOW_SECONDS = 15 * 60;
export const LOGIN_RATE_MAX_FAILURES = 10;
export const LOGIN_RATE_BLOCK_SECONDS = 15 * 60;
