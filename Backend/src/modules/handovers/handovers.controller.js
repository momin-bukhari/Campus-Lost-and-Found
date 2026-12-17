export function createHandoversController(service) {
  return {
    create: async (req, res) => res.status(201).json({ data: await service.create(req.user, req.params.deskId, req.body, req.get("idempotency-key")) }),
    preview: async (req, res) => res.status(200).json(await service.preview(req.user, req.params.deskId, req.body)),
    list: async (req, res) => res.status(200).json(await service.list(req.user, req.params.deskId ?? null, req.validatedQuery)),
    get: async (req, res) => res.status(200).json({ data: await service.get(req.user, req.params.deskId ?? null, req.params.id) }),
    reverse: async (req, res) => res.status(200).json({ data: await service.reverse(req.user, req.params.deskId, req.params.id, req.body, req.get("idempotency-key")) }),
    correct: async (req, res) => res.status(200).json({ data: await service.correct(req.user, req.params.deskId, req.params.id, req.body, req.get("idempotency-key")) }),
  };
}
