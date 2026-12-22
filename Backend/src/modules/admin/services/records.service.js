import { foundItemInclude, foundPhotos } from "../../found-items/data/found-item.data.js";
import { prisma } from "../../../config/prisma.js";
import { operationsScope, relatedPeople } from "../data/operations.scope.js";
import { audit, change, missing } from "../admin.shared.js";
import {
  claims, dateRange, handovers, itemCard, items, label, lossCard, losses, orderPage, person,
  readOptions, receiptCard, receipts,
} from "../data/records.data.js";
import { contains, handoverSearch, itemMatch, lossMatch } from "../data/record-search.js";

export function searchRecords(user, deskId, query) {
  return prisma.$transaction(async (tx) => {
    const scope = await operationsScope(tx, user, deskId);
    const { q, kind } = query;
    const paging = orderPage(query);
    const [found, lost, pickedUp, people] = await Promise.all([
      (!kind || kind === "items") ? tx.foundItem.findMany({
        where: { AND: [scope.items, q ? itemMatch(q) : {}] }, select: items, ...paging,
      }) : [],
      (!kind || kind === "lost-requests") ? tx.lostRequest.findMany({
        where: { AND: [scope.losses, q ? lossMatch(q) : {}] }, select: losses, ...paging,
      }) : [],
      (!kind || kind === "handovers") ? tx.handover.findMany({
        where: { foundItem: scope.custody, handedOverAt: dateRange(query), OR: handoverSearch(q) },
        select: handovers, ...orderPage(query, receipts),
      }) : [],
      deskId && !kind ? tx.user.findMany({
        where: { AND: [relatedPeople(scope), q ? { name: contains(q) } : {}] },
        select: person, ...orderPage(query, [{ name: "asc" }, { id: "asc" }]),
      }) : [],
    ]);
    return { items: found.map(itemCard), "lost-requests": lost.map((row) => lossCard(row)), handovers: pickedUp.map(receiptCard), people };
  }, readOptions);
}

export function campusRecord(kind, id) {
  return prisma.$transaction(async (tx) => {
    if (kind === "items") {
      const row = await tx.foundItem.findUnique({ where: { id }, select: {
        ...items, photos: foundItemInclude.photos, description: true, verifiedAt: true, visibleUntil: true, locationNote: true,
        foundLocation: { select: { ...label, serviceDesks: {
          where: { removedAt: null, desk: { isActive: true } }, select: { desk: { select: label } },
        }, desks: { where: { isActive: true }, select: label } } },
      } });
      if (!row) throw missing();
      const { serviceDesks, desks, ...location } = row.foundLocation;
      const served = [...new Map([...desks, ...serviceDesks.map(({ desk }) => desk)].map((desk) => [desk.id, desk])).values()];
      return itemCard({ ...row, photos: foundPhotos(row.photos), foundLocation: location, servedDesks: served });
    }
    if (kind === "lost-requests") {
      const row = await tx.lostRequest.findUnique({ where: { id }, select: {
        ...losses, description: true, filedAtDesk: { select: label },
        areas: { where: { removedAt: null }, select: { location: { select: label }, school: { select: label } } },
      } });
      if (!row) throw missing();
      return lossCard(row);
    }
    const row = await tx.handover.findUnique({ where: { id }, select: handovers });
    if (!row) throw missing();
    return receiptCard(row);
  }, readOptions);
}

export function deskHandover(user, deskId, id) {
  return prisma.$transaction(async (tx) => {
    const scope = await operationsScope(tx, user, deskId);
    const row = await tx.handover.findFirst({ where: { id, foundItem: scope.custody }, select: handovers });
    if (!row) throw missing();
    return receiptCard(row);
  }, readOptions);
}

export function deskPerson(user, deskId, id, query) {
  return prisma.$transaction(async (tx) => {
    const scope = await operationsScope(tx, user, deskId);
    const profile = await tx.user.findFirst({ where: { id, ...relatedPeople(scope) }, select: person });
    if (!profile) throw missing();
    const itemWhere = { AND: [scope.items, { finderId: id }] };
    const lossWhere = { AND: [scope.losses, { requesterId: id }] };
    const claimWhere = { reporterId: id, foundItem: scope.custody };
    const handoverWhere = { recipientId: id, foundItem: scope.custody };
    const paging = orderPage(query);
    const [found, lost, claimed, collected, flags, finds, requests, claimCount, collections] = await Promise.all([
      tx.foundItem.findMany({ where: itemWhere, select: items, ...paging }),
      tx.lostRequest.findMany({ where: lossWhere, select: losses, ...paging }),
      tx.claim.findMany({ where: claimWhere, select: claims, ...paging }),
      tx.handover.findMany({ where: handoverWhere, select: handovers, ...orderPage(query, receipts) }),
      tx.userFlag.findMany({ where: { userId: id, deskId }, ...paging }),
      tx.foundItem.count({ where: itemWhere }), tx.lostRequest.count({ where: lossWhere }),
      tx.claim.count({ where: claimWhere }), tx.handover.count({ where: handoverWhere }),
    ]);
    return {
      ...profile, counts: { finds, requests, claims: claimCount, collections }, flags,
      items: found.map(itemCard), "lost-requests": lost.map((row) => lossCard(row)),
      claims: claimed.map((row) => ({ ...row, foundItem: itemCard(row.foundItem) })), handovers: collected.map(receiptCard),
    };
  }, readOptions);
}

export function flagPerson(user, deskId, id, reason) {
  return change(async (tx) => {
    const scope = await operationsScope(tx, user, deskId, { write: true });
    if (!await tx.user.findFirst({ where: { id, ...relatedPeople(scope) }, select: { id: true } })) throw missing();
    const flag = await tx.userFlag.create({ data: { userId: id, deskId, authorId: user.id, reason } });
    await audit(tx, user, "desk.participant.flag", "USER_FLAG", flag.id, { participantId: id }, deskId);
    return flag;
  });
}
