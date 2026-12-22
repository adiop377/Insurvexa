const AppError = require('../utils/AppError');

function validate(schema, source = 'body') {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.join('.') || source,
        message: issue.message,
      }));
      const firstMessage = details[0] ? `${details[0].field}: ${details[0].message}` : 'Validation failed';
      return next(AppError.badRequest(firstMessage, details, 'VALIDATION_ERROR'));
    }
    req[source] = result.data;
    return next();
  };
}

module.exports = { validate };
