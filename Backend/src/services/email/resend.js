const SEND_TIMEOUT_MS = 10_000;

function retryDelay(value) {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value) * 1_000;
  return Math.max(0, Date.parse(value) - Date.now()) || 0;
}

export function createResendSender({ apiKey, from, fetchEmail = fetch }) {
  return async function sendEmail({ key, to, subject, text }) {
    let response;
    let body;
    try {
      response = await fetchEmail("https://api.resend.com/emails", {
        method: "POST",
        redirect: "error",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify({ from, to: [to], subject, text }),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      body = await response.json().catch(() => null);
    } catch {
      return { retryable: true, reason: "provider_connection" };
    }

    if (response.ok && typeof body?.id === "string" && body.id) return { id: body.id };

    const { status } = response;
    return {
      retryable: response.ok || status === 408 || status === 429 || status >= 500
        || (status === 409 && body?.name === "concurrent_idempotent_requests"),
      reason: response.ok ? "provider_invalid_response" : `provider_http_${status}`,
      retryAfterMs: retryDelay(response.headers.get("retry-after")),
    };
  };
}
