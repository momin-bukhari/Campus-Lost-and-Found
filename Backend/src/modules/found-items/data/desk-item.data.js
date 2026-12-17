import { foundItemInclude, foundPhotos, foundReference } from "./found-item.data.js";

export const deskItemInclude = {
  ...foundItemInclude,
  finder: { select: { id: true, name: true, status: true, emailVerifiedAt: true } },
};

export function presentDeskItem(record, deskId) {
  return {
    id: record.id,
    referenceNumber: foundReference(record.referenceNumber),
    status: record.status,
    version: record.version,
    classificationStatus: record.classificationStatus,
    category: record.category,
    desk: record.desk,
    filedAtDeskId: record.filedAtDeskId,
    source: record.filedAtDeskId ? "DESK" : "SELF_SERVICE",
    finder: record.finder ? { id: record.finder.id, name: record.finder.name, status: record.finder.status } : null,
    contact: record.contactName ? { name: record.contactName, email: record.contactEmail, phone: record.contactPhone } : null,
    participantType: record.participantType,
    description: record.description,
    locationNote: record.locationNote,
    foundLocation: record.foundLocation,
    foundAt: record.foundAt,
    createdAt: record.createdAt,
    verifiedAt: record.verifiedAt,
    visibleUntil: record.visibleUntil,
    handInMethod: record.handInMethod,
    physicalTag: record.physicalTag,
    shelf: record.shelf,
    photos: foundPhotos(record.photos, deskId),
  };
}
