export const lossReference = (number) => `LR-${String(number).padStart(5, "0")}`;
export const effectiveLossStatus = (record, now) => record.status === "OPEN" && record.expiresAt <= now ? "EXPIRED" : record.status;

function ownerActions(status) {
  if (status === "OPEN") return ["EDIT", "CLOSE", "EXTEND"];
  if (status === "EXPIRED" || status === "CLOSED_NOT_NEEDED") return ["REOPEN"];
  return [];
}

export function toPublicLostRequest(record, { staff = false, deskId = null, active = true, now = new Date() } = {}) {
  const status = effectiveLossStatus(record, now);
  return {
    id: record.id,
    referenceNumber: lossReference(record.referenceNumber),
    status,
    ...(staff ? {} : { allowedActions: active ? ownerActions(status) : [] }),
    category: record.category ? {
      id: record.category.id,
      name: record.category.name,
      icon: record.category.icon ?? null,
    } : null,
    description: record.description ?? null,
    proofDetail: record.proofDetail ?? null,
    approximateLoss: record.approximateLoss ?? null,
    expiresAt: record.expiresAt,
    ...(staff ? {} : { matchesLink: `/api/v1/lost-requests/${record.id}/matches` }),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    photos: (record.photos ?? []).map(({ id, slot }) => {
      const path = `/api/v1/photos/${id}`;
      const scope = deskId ? `&deskId=${deskId}` : "";
      return { id, slot, url: `${path}?size=full${scope}`, thumbnailUrl: `${path}?size=thumb${scope}` };
    }),
    areas: (record.areas ?? []).filter((area) => !area.removedAt).map((area) => ({
      id: area.id,
      schoolId: area.schoolId,
      school: area.school ? { id: area.school.id, name: area.school.name, code: area.school.code } : null,
      locationId: area.locationId,
      location: area.location ? { id: area.location.id, name: area.location.name, schoolId: area.location.schoolId } : null,
      note: area.note ?? null,
    })),
    ...(staff ? {
      requester: record.requester ? {
        id: record.requester.id,
        name: record.requester.name,
        email: record.requester.email,
      } : null,
      participantType: record.participantType ?? null,
      contact: record.requester ? null : {
        name: record.contactName ?? null,
        email: record.contactEmail ?? null,
        phone: record.contactPhone ?? null,
      },
      filedAtDeskId: record.filedAtDeskId ?? null,
    } : {}),
  };
}
