class ApiResponse {
  static success(res, data = null, message = 'Success', statusCode = 200, meta = null) {
    const payload = { success: true, message, data };
    if (meta) payload.meta = meta;
    return res.status(statusCode).json(payload);
  }

  static created(res, data = null, message = 'Created successfully') {
    return ApiResponse.success(res, data, message, 201);
  }

  static paginated(res, { items, total, page, limit }, message = 'Success') {
    const totalPages = Math.max(1, Math.ceil(total / limit));
    return res.status(200).json({
      success: true,
      message,
      data: items,
      meta: {
        total,
        page,
        limit,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    });
  }

  static error(res, message = 'An error occurred', statusCode = 500, code = 'INTERNAL_ERROR', details = null) {
    const payload = { success: false, message, code };
    if (details) payload.details = details;
    return res.status(statusCode).json(payload);
  }
}

module.exports = ApiResponse;
