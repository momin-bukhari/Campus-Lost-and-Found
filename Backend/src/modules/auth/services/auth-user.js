export const toPublicUser = (user) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  status: user.status,
  emailVerifiedAt: user.emailVerifiedAt,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

export function audit(tx, { actorId = null, subjectId, action, details = {} }) {
  return tx.auditEvent.create({
    data: {
      actorId,
      action,
      subjectType: "USER",
      subjectId,
      details,
    },
  });
}

export async function revokeSessions(tx, userId, now, changes = {}) {
  await tx.user.update({ where: { id: userId }, data: { ...changes, authVersion: { increment: 1 } } });
  await tx.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
}
