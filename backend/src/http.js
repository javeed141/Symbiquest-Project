export class HttpError extends Error {
  constructor(status, detail) {
    super(detail);
    this.status = status;
  }
}

export function parse(schema, input, detail, status = 422) {
  const result = schema.safeParse(input);
  if (!result.success) throw new HttpError(status, detail);
  return result.data;
}
