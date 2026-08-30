// Runs before test files are imported. AppModule validates config at import time,
// so env overrides must be in place before then (setting them in beforeAll is too late).
process.env.ALLOW_PRIVATE_ENDPOINTS = 'true';
