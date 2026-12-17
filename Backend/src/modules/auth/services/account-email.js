import { generateOpaqueToken, hashOpaqueToken } from "./crypto.service.js";

export async function queuePasswordLink(tx, user, now, invite = false) {
  const token = generateOpaqueToken();
  const purpose = invite ? "OPERATOR_INVITE" : "RESET_PASSWORD";
  const row = await tx.accountToken.create({ data: {
    userId: user.id,
    purpose,
    tokenHash: hashOpaqueToken(token),
    expiresAt: new Date(now.getTime() + (invite ? 24 : 1) * 3_600_000),
  } });
  await tx.outboxJob.create({ data: {
    eventKey: `auth.${invite ? "invite" : "reset"}:${row.id}`,
    kind: invite ? "EMAIL_OPERATOR_INVITE" : "EMAIL_PASSWORD_RESET",
    payload: { to: user.email, token },
    nextAttemptAt: now,
  } });
}

export async function revokeSessions(tx, userId, now, changes = {}) {
  await tx.user.update({ where: { id: userId }, data: { ...changes, authVersion: { increment: 1 } } });
  await tx.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
}
