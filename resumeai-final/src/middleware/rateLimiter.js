const rateLimit = require('express-rate-limit');
const slowDown  = require('express-slow-down');

const generalLimiter = rateLimit({ windowMs: 15*60*1000, max: 200, standardHeaders: true, legacyHeaders: false });
const loginLimiter   = rateLimit({ windowMs: 15*60*1000, max: 10, skipSuccessfulRequests: true });
const signupLimiter  = rateLimit({ windowMs: 60*60*1000, max: 5 });
const speedLimiter   = slowDown({ windowMs: 15*60*1000, delayAfter: 3, delayMs: (u) => (u - 3) * 500 });

module.exports = { generalLimiter, loginLimiter, signupLimiter, speedLimiter };
