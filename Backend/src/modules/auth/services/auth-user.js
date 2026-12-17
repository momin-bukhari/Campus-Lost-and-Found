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
