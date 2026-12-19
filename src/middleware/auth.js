import { supabaseAdmin } from '../config/supabase.js';

export async function authenticate(req, res, next) {
  try {
    const localDev = process.env.RENDER !== 'true' && ['development', 'test'].includes(process.env.NODE_ENV)
      && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
      && !req.headers['x-forwarded-for'];
    if (localDev && req.headers['x-dev-admin'] === 'true') {
      req.user = { id: 'dev-admin', email: 'dev-admin@example.invalid', role: 'SUPER_ADMIN', profile: { full_name: 'Dev Admin' } };
      return next();
    }
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, message: 'Missing or invalid authorization token' });
    }

    const token = authHeader.split(' ')[1];
    if (!supabaseAdmin) {
      return res.status(503).json({ success: false, message: 'Authentication service not configured' });
    }

    const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !user) {
      return res.status(401).json({ success: false, message: 'Invalid or expired token' });
    }

    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('id, email, full_name, status, roles(name)')
      .eq('id', user.id)
      .maybeSingle();
    if (profileError) return res.status(503).json({ message: 'Unable to load account permissions.' });

    if (profile?.status === 'DISABLED' || profile?.status === 'SUSPENDED') {
      return res.status(403).json({ success: false, message: 'Account is disabled or suspended' });
    }

    req.user = {
      id: user.id,
      email: user.email,
      role: profile?.roles?.name || 'CUSTOMER',
      profile,
    };
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Insufficient permissions' });
    }
    next();
  };
}
