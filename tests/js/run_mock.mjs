// Arranca el Supabase simulado y escribe su dirección (para las pruebas en navegador).
import { createMock } from './mock_supabase.mjs';
const m = await createMock();
console.log(m.url);
