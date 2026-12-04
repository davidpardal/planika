// Función de Supabase «panel-visitas»: cifras de Google Analytics para planikaapp.com/panel.html.
// Toda la lógica está en ga.mjs (probada en tests/js/panel_visitas.test.mjs). Se despliega con verify_jwt = false
// porque la propia función comprueba la sesión y el permiso con la rpc is_admin.
// @ts-ignore: módulo JavaScript
import { handle } from './ga.mjs';

Deno.serve((req: Request) =>
  handle(req, {
    SUPABASE_URL: Deno.env.get('SUPABASE_URL'),
    SUPABASE_ANON_KEY: Deno.env.get('SUPABASE_ANON_KEY'),
    GA_SERVICE_ACCOUNT: Deno.env.get('GA_SERVICE_ACCOUNT'),
    GA_PROPERTY_ID: Deno.env.get('GA_PROPERTY_ID'),
  })
);
