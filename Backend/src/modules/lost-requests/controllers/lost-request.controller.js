import { lostRequestService } from "../services/lost-request.service.js";

export function createLostRequestController(service = lostRequestService) {
  return {
    create: async (req, res) => {
      const data = await service.create(req.user, req.body, req.get("idempotency-key"));
      res.status(201).json({ data });
    },
    listMine: async (req, res) => {
      res.status(200).json(await service.listMine(req.user, req.validatedQuery));
    },
    getMine: async (req, res) => {
      const data = await service.getMine(req.user, req.params.id);
      res.status(200).json({ data });
    },
    update: async (req, res) => {
      const data = await service.update(req.user, req.params.id, req.body, req.get("idempotency-key"));
      res.status(200).json({ data });
    },
    close: async (req, res) => {
      const data = await service.close(req.user, req.params.id, req.body, req.get("idempotency-key"));
      res.status(200).json({ data });
    },
    extend: async (req, res) => {
      const data = await service.extend(req.user, req.params.id, req.body, req.get("idempotency-key"));
      res.status(200).json({ data });
    },
    reopen: async (req, res) => {
      const data = await service.reopen(req.user, req.params.id, req.body, req.get("idempotency-key"));
      res.status(200).json({ data });
    },
    staffList: async (req, res) => {
      const pageSize = req.path.startsWith("/desks/") ? 25 : 20;
      const data = await service.listStaff(req.user, { pageSize, ...req.validatedQuery }, req.params.deskId);
      res.status(200).json(data);
    },
    staffGet: async (req, res) => {
      const data = await service.getStaff(req.user, req.params.id, req.params.deskId);
      res.status(200).json({ data });
    },
    staffCreate: async (req, res) => {
      const data = await service.createForDesk(req.user, req.params.deskId, req.body, req.get("idempotency-key"));
      res.status(201).json({ data });
    },
    superList: async (req, res) => {
      const data = await service.listStaff(req.user, req.validatedQuery);
      res.status(200).json(data);
    },
    superGet: async (req, res) => {
      const data = await service.getStaff(req.user, req.params.id);
      res.status(200).json({ data });
    },
  };
}

export const lostRequestController = createLostRequestController();
