export class AppError extends Error {
  constructor(status, message, fields, extra) { super(message); this.status = status; this.fields = fields; this.extra = extra }
}
export const fail = (status, message, fields, extra) => { throw new AppError(status, message, fields, extra) }

export function parse(schema, data) {
  const r = schema.safeParse(data ?? {})
  if (r.success) return r.data
  const fields = {}
  for (const i of r.error.issues) fields[i.path[0] ?? 'form'] ??= i.message
  fail(400, 'Please check the highlighted fields.', fields)
}
