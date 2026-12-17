import { ageFilter, pendingAtDeskWhere } from "../../found-items/services/pending-items.service.js";
import { deskListFilters, foundReference } from "../../found-items/data/found-item.data.js";
import { operationsScope } from "../data/operations.scope.js";
import { audit, change, invalid } from "../admin.shared.js";
import { dateRange, handovers, items, latest, lossCard, losses, receipts } from "../data/records.data.js";
import { contains, handoverSearch } from "../data/record-search.js";
import { auditCard, auditWhere } from "./audit.service.js";

export function exportRecords(user, deskId, query) {
  return change(async (tx) => {
    const { dataset } = query;
    if (!deskId && dataset !== "audit") throw invalid("Select audit for a campus-wide export.");
    const scope = await operationsScope(tx, user, deskId);
    const maxRows = 10_000;
    const paging = { take: maxRows + 1, orderBy: latest };
    let rows;
    let headers;
    let columns;
    if (dataset === "audit") {
      rows = await tx.auditEvent.findMany({ where: await auditWhere(tx, scope, deskId, query), ...paging });
      headers = ["Time", "Action", "Actor", "Subject type", "Subject", "Desk", "Details"];
      columns = (row) => [row.createdAt, row.action, row.actorId, row.subjectType, row.subjectId, row.deskId,
        JSON.stringify(auditCard(row, deskId).details)];
    } else if (dataset === "pending") {
      const settings = await tx.campusSettings.findUniqueOrThrow({ where: { id: 1 } });
      const where = { ...pendingAtDeskWhere(deskId), ...deskListFilters(query), AND: [{ createdAt: ageFilter(query.age, new Date(), settings) }] };
      rows = await tx.foundItem.findMany({ where, select: items, ...paging, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
      headers = ["Reference", "Reported", "Category", "Found location", "Status"];
      columns = (row) => [foundReference(row.referenceNumber), row.createdAt, row.category?.name, row.foundLocation.name, row.status];
    } else if (dataset === "handovers") {
      rows = await tx.handover.findMany({ where: {
        foundItem: { ...scope.custody, categoryId: query.categoryId === "general" ? null : query.categoryId },
        operatorId: query.operatorId, recipientId: query.recipientId, OR: handoverSearch(query.q),
        recipientName: query.recipient ? contains(query.recipient) : undefined, handedOverAt: dateRange(query),
      }, select: handovers, ...paging, orderBy: receipts });
      headers = ["Receipt", "Item", "Recipient", "Operator", "Collected", "Reversed"];
      columns = (row) => [row.id, foundReference(row.foundItem.referenceNumber), row.recipientName, row.operator.name, row.handedOverAt, row.reversedAt];
    } else {
      rows = await tx.lostRequest.findMany({ where: { AND: [scope.losses, {
        createdAt: dateRange(query), categoryId: query.categoryId === "general" ? undefined : query.categoryId,
      }] }, select: losses, ...paging });
      headers = ["Reference", "Reported", "Category", "Status", "Expires"];
      columns = (row) => [lossCard(row).referenceNumber, row.createdAt, row.category.name, lossCard(row).status, row.expiresAt];
    }
    if (rows.length > maxRows) throw invalid("Narrow the export filters to 10,000 rows or fewer.");
    await audit(tx, user, "audit.export", "EXPORT", deskId ?? user.id, { dataset, rows: rows.length }, deskId);
    return { headers, rows, columns };
  });
}
