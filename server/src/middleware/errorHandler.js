function errorHandler(err, req, res, next) {
  console.error(err);

  if (err.code === 'P2002') {
    const field = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : err.meta?.target;
    return res.status(409).json({ error: `A record with that ${field || 'value'} already exists` });
  }
  if (err.code === 'P2025') {
    return res.status(404).json({ error: 'Record not found' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload too large' });
  }

  const status = err.status || 500;
  res.status(status).json({ error: err.message || 'Something went wrong' });
}

module.exports = errorHandler;
