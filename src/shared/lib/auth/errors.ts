export class AuthError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 401 | 403 | 404 | 409 | 429 | 500 = 400,
    public readonly code = "AUTH_ERROR",
  ) {
    super(message);
    this.name = "AuthError";
  }
}

export function toAuthErrorResponse(error: unknown): {
  status: number;
  body: { message: string; code?: string };
} {
  if (error instanceof AuthError) {
    return {
      status: error.status,
      body: { message: error.message, code: error.code },
    };
  }

  return {
    status: 500,
    body: { message: "Не удалось выполнить операцию. Попробуйте позже." },
  };
}
