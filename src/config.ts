/**
 * Endereço e chave PUBLICÁVEL do Supabase (sb_publishable_...).
 * Podem ficar no código: quem protege os dados é o login com RLS.
 * NUNCA coloque aqui a chave "secret" ou "service_role", nem a senha do banco.
 * Para testar as telas sem conta: npm run dev -- --mode aparelho
 */
const soLocal = import.meta.env.MODE === 'aparelho'
export const SUPABASE_URL = soLocal ? '' : 'https://ygefllakbpxehhrhvrgb.supabase.co'
export const SUPABASE_CHAVE_PUBLICAVEL = soLocal ? '' : 'sb_publishable_LgaGgp2LGctQvBjCK-J3Qw_mfa4y3SL'
