export function createClaimsController(service) {
  return {
    create: async (req, res) => res.status(201).json({ data: await service.create(req.user, req.params.id, req.body, req.get("idempotency-key")) }),
    mine: async (req, res) => res.status(200).json(await service.list(req.user, req.validatedQuery)),
    ownGet: async (req, res) => res.status(200).json({ data: await service.get(req.user, req.params.id) }),
    withdraw: async (req, res) => res.status(200).json({ data: await service.withdraw(req.user, req.params.id, req.body, req.get("idempotency-key")) }),
    staffList: async (req, res) => res.status(200).json(await service.list(req.user, req.validatedQuery, req.params.deskId)),
    staffGet: async (req, res) => res.status(200).json({ data: await service.get(req.user, req.params.id, req.params.deskId) }),
    superList: async (req, res) => res.status(200).json(await service.list(req.user, req.validatedQuery)),
    superGet: async (req, res) => res.status(200).json({ data: await service.get(req.user, req.params.id) }),
  };
}
