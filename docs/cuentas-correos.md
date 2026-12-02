# Plantillas de correo de Supabase Auth

Para *Authentication → Emails → Templates*. Las tres llevan el enlace y el **código** (`{{ .Token }}`): en el iPhone,
la app de la pantalla de inicio no abre los enlaces del correo y se entra escribiendo el código.

## Magic Link (entrar en una cuenta que ya existe)

Asunto: `Tu código para entrar en Planika: {{ .Token }}`

```html
<h2>Entra en Planika</h2>
<p>Tu código es:</p>
<p style="font-size:28px;font-weight:800;letter-spacing:6px">{{ .Token }}</p>
<p>Escríbelo en Planika, o pulsa aquí desde el móvil donde quieres tus planes:</p>
<p><a href="{{ .ConfirmationURL }}">Entrar en Planika</a></p>
<p style="color:#666">Caduca en 1 hora. Si no lo has pedido tú, ignora este correo.</p>
```

## Confirm signup (cuenta nueva con correo)

Asunto: `Tu código para Planika: {{ .Token }}`

```html
<h2>Tus planes, en todos tus móviles</h2>
<p>Tu código es:</p>
<p style="font-size:28px;font-weight:800;letter-spacing:6px">{{ .Token }}</p>
<p>Escríbelo en Planika, o pulsa aquí:</p>
<p><a href="{{ .ConfirmationURL }}">Confirmar mi correo</a></p>
<p style="color:#666">Si no lo has pedido tú, ignora este correo.</p>
```

## Change Email Address (añadir el correo a la cuenta anónima)

Asunto: `Tu código para guardar tus planes: {{ .Token }}`

```html
<h2>Guarda tus planes con tu correo</h2>
<p>Tu código es:</p>
<p style="font-size:28px;font-weight:800;letter-spacing:6px">{{ .Token }}</p>
<p>Escríbelo en Planika, o pulsa aquí:</p>
<p><a href="{{ .ConfirmationURL }}">Confirmar mi correo</a></p>
<p style="color:#666">A partir de ahora podrás entrar con {{ .NewEmail }} en cualquier móvil. Si no lo has pedido tú, ignora este correo.</p>
```
