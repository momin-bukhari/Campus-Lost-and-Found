import { Router } from "express";
import { z } from "zod";
import { authenticate, requireActive, requireRole } from "../../../middleware/auth.js";
import { validate } from "../../../middleware/validate.js";
import { idParams, page, reason, send, uuid } from "../admin.shared.js";
import { auditQuery, exportQuery, recordKinds, searchQuery } from "../validation/records.validation.js";
import { campusRecord, deskHandover, deskPerson, flagPerson, searchRecords } from "../services/records.service.js";
import { deskDashboard } from "../services/desk-dashboard.service.js";
import { readAudit } from "../services/audit.service.js";
import { sendCsv } from "../controllers/record-export.controller.js";

export const deskRecordsRoutes = Router();
export const campusRecordsRoutes = Router();
const desk = z.object({ deskId: uuid });
const deskPersonParams = desk.extend(idParams.shape);
const staff = [authenticate, requireRole("DESK_OPERATOR", "SUPER_ADMIN")];

deskRecordsRoutes.get("/desks/:deskId/dashboard", ...staff, validate(desk, "params"),
  send((req) => deskDashboard(req.user, req.params.deskId)));
deskRecordsRoutes.get("/desks/:deskId/search", ...staff, validate(desk, "params"), validate(searchQuery, "query"),
  send((req) => searchRecords(req.user, req.params.deskId, req.validatedQuery)));
deskRecordsRoutes.get("/desks/:deskId/handovers/:id", ...staff, validate(deskPersonParams, "params"),
  send((req) => deskHandover(req.user, req.params.deskId, req.params.id)));
deskRecordsRoutes.get("/desks/:deskId/people/:id", ...staff, validate(deskPersonParams, "params"), validate(z.object(page), "query"),
  send((req) => deskPerson(req.user, req.params.deskId, req.params.id, req.validatedQuery)));
deskRecordsRoutes.post("/desks/:deskId/people/:id/flags", ...staff, requireActive,
  validate(deskPersonParams, "params"), validate(z.object({ reason }).strict()),
  send((req) => flagPerson(req.user, req.params.deskId, req.params.id, req.body.reason), 201));
deskRecordsRoutes.get("/desks/:deskId/audit", ...staff, validate(desk, "params"), validate(auditQuery, "query"),
  send((req) => readAudit(req.user, req.params.deskId, req.validatedQuery)));
deskRecordsRoutes.get("/desks/:deskId/export", ...staff, validate(desk, "params"), validate(exportQuery, "query"),
  (req, res) => sendCsv(req, res, req.params.deskId));

campusRecordsRoutes.get("/records", validate(searchQuery, "query"),
  send((req) => searchRecords(req.user, null, req.validatedQuery)));
campusRecordsRoutes.get("/records/:kind/:id", validate(idParams.extend({ kind: recordKinds }), "params"),
  send((req) => campusRecord(req.params.kind, req.params.id)));
campusRecordsRoutes.get("/audit", validate(auditQuery, "query"), send((req) => readAudit(req.user, null, req.validatedQuery)));
campusRecordsRoutes.get("/export", validate(exportQuery, "query"), (req, res) => sendCsv(req, res, null));
