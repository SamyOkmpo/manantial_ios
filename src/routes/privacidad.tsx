import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ContactEmail,
  LEGAL,
  LegalList,
  LegalPage,
  LegalSection,
  LegalValue,
} from "@/components/legal/LegalParts";

// Política de privacidad (dic. 2026, requisito de la App Store). Pública, sin
// sesión, también en la web. Si cambia lo que se guarda o con quién se
// comparte, actualizar aquí, en PrivacyInfo.xcprivacy y en la ficha de la
// App Store («Privacidad de la app»).

export const Route = createFileRoute("/privacidad")({
  head: () => ({
    meta: [
      { title: "Privacidad · Manantial" },
      { name: "description", content: "Qué datos guarda Manantial, para qué y cómo borrarlos." },
    ],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <LegalPage
      title="Privacidad"
      subtitle="Qué guardamos, para qué, con quién lo compartimos y cómo borrarlo."
    >
      <LegalSection title="En pocas palabras">
        <LegalList>
          <li>Guardamos solo lo necesario para acompañar tu lectura.</li>
          <li>No hay publicidad, no te rastreamos entre apps o webs y no vendemos tus datos.</li>
          <li>Puedes borrar tu cuenta y todo lo guardado desde la propia app, cuando quieras.</li>
        </LegalList>
      </LegalSection>

      <LegalSection title="Quién es el responsable">
        <p>
          Manantial es una app de <LegalValue value={LEGAL.owner} />, con sede en{" "}
          <LegalValue value={LEGAL.country} />. Para cualquier pregunta sobre tus datos escríbenos a{" "}
          <ContactEmail />.
        </p>
      </LegalSection>

      <LegalSection title="Qué datos guardamos">
        <p>
          <strong>Sin cuenta.</strong> Puedes leer sin registrarte. La primera vez que guardas algo
          (un subrayado, una nota, tu racha…) se crea un <em>invitado</em>: un usuario anónimo en
          nuestro servidor, sin nombre ni correo, identificado solo por un código que queda en este
          dispositivo. Tus datos se guardan en el servidor ligados a ese código; si borras la app o
          los datos del navegador sin crear cuenta, ya no podrás recuperarlos.
        </p>
        <p>
          <strong>Con cuenta.</strong> Tu correo, tu nombre y, si la subes, tu foto de perfil. Si
          entras con Google recibimos de Google tu nombre, correo y foto. La contraseña la guarda
          nuestro proveedor de cuentas cifrada; nosotros nunca la vemos.
        </p>
        <p>
          <strong>Lo que haces en la app</strong> (con o sin cuenta):
        </p>
        <LegalList>
          <li>
            Lectura: capítulos leídos o escuchados, días de lectura, racha, meta diaria, logros,
            devocionales leídos y pestañas de lectura abiertas.
          </li>
          <li>Lo que guardas: subrayados, notas, reflexiones, favoritos y tus ajustes.</li>
          <li>
            Comunidad (solo con cuenta): tus comentarios, «me gusta», amistades, avisos de
            actividad, y las denuncias y bloqueos que hagas.
          </li>
          <li>Las sugerencias que nos envías (y el correo de contacto, si lo pones).</li>
        </LegalList>
        <p>
          <strong>Lo que es público.</strong> En la comunidad, otras personas ven tu nombre, tu
          foto, tus comentarios y tu constancia (racha, mejor racha, capítulos leídos y logros).{" "}
          <em>Qué lees, tus notas y tus subrayados nunca se muestran a nadie.</em>
        </p>
        <p>
          <strong>En tu dispositivo</strong> se guardan además preferencias y copias para usar la
          app sin conexión (capítulos descargados, últimos capítulos leídos). Las preferencias de
          apariencia viajan en una cookie técnica para que la página se vea bien al abrirse. No
          usamos cookies de publicidad ni de análisis de terceros.
        </p>
      </LegalSection>

      <LegalSection title="Para qué los usamos">
        <LegalList>
          <li>Darte el servicio: sincronizar tu lectura, racha, notas y subrayados.</li>
          <li>Mostrar la comunidad y avisarte de respuestas, «me gusta» y amigos.</li>
          <li>Moderar: revisar denuncias y proteger a la comunidad.</li>
          <li>
            Mejorar la app con estadísticas internas agregadas (por ejemplo, cuántas personas leen
            cada día). No se usan para publicidad ni se venden.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title="Con quién se comparten">
        <p>Solo con los proveedores que hacen funcionar la app, para ese fin:</p>
        <LegalList>
          <li>
            <strong>Supabase</strong>: base de datos, cuentas y archivos (fotos de perfil). Ahí se
            guarda todo lo anterior.
          </li>
          <li>
            <strong>Vercel</strong>: aloja la web y las funciones del servidor; recibe las
            peticiones técnicas (dirección IP, navegador) como cualquier servidor web.
          </li>
          <li>
            <strong>Google Gemini</strong>: cuando usas «Explorar versículo» o «Buscar por idea» se
            le envía el versículo o lo que escribes en la búsqueda, nunca tu nombre, correo ni tus
            notas. Las búsquedas por idea se guardan en una caché compartida y anónima hasta 60
            días.
          </li>
          <li>
            <strong>Google</strong> (inicio de sesión): solo si eliges «Continuar con Google».
          </li>
          <li>
            <strong>YouTube</strong>: la música se reproduce con el reproductor de YouTube, que
            puede recoger datos según la política de privacidad de Google.
          </li>
          <li>
            <strong>API.Bible</strong>: algunas traducciones (NBLA, NVI, NTV…) llegan desde
            API.Bible. Su licencia exige informar de forma anónima qué textos se muestran (sistema
            «FUMS»), con un identificador aleatorio de dispositivo y de sesión, sin datos
            personales.
          </li>
        </LegalList>
        <p>
          No vendemos ni alquilamos tus datos, no los usamos para publicidad y no hacemos
          seguimiento entre apps o webs de otras empresas.
        </p>
      </LegalSection>

      <LegalSection title="Cuánto tiempo los guardamos">
        <LegalList>
          <li>Con cuenta: mientras la tengas. Al eliminarla se borra todo.</li>
          <li>
            Invitados: si pasan más de 30 días sin usar la app, el invitado y todo lo guardado se
            borran automáticamente.
          </li>
          <li>
            Denuncias: el tiempo necesario para resolverlas y evitar abusos repetidos. Un comentario
            borrado por moderación se elimina de forma definitiva.
          </li>
          <li>Registros técnicos de los proveedores: según sus propios plazos.</li>
        </LegalList>
      </LegalSection>

      <LegalSection title="Cómo borrar tu cuenta y tus datos">
        <p>
          En la app: <strong>Perfil → Eliminar cuenta</strong> (al final del Perfil). Escribes
          ELIMINAR para confirmar y se borran al instante tu cuenta, tu lectura, notas, subrayados,
          favoritos, comentarios y amistades. No se puede deshacer.
        </p>
        <p>
          Si no puedes entrar, escríbenos a <ContactEmail /> desde el correo de tu cuenta y la
          borraremos. También puedes pedirnos una copia de tus datos o que corrijamos algo.
        </p>
      </LegalSection>

      <LegalSection title="Tus derechos">
        <p>
          Tratamos tus datos conforme a la Ley 1581 de 2012 de Colombia sobre protección de datos
          personales y sus normas complementarias. Tienes derecho a conocer, actualizar, rectificar
          y suprimir tus datos, a pedir prueba de tu autorización, a saber cómo los usamos y a
          revocar esa autorización. Para ejercerlos escríbenos a <ContactEmail />; responderemos en
          los plazos que fija la ley. Si no quedas conforme, puedes acudir a la Superintendencia de
          Industria y Comercio (SIC).
        </p>
      </LegalSection>

      <LegalSection title="Menores">
        <p>
          Manantial no está pensada para menores de 13 años. Si eres menor de edad, usa la comunidad
          con permiso de tus padres o tutores.
        </p>
      </LegalSection>

      <LegalSection title="Seguridad">
        <p>
          Las conexiones van cifradas (HTTPS) y cada persona solo puede leer y cambiar sus propios
          datos (reglas de acceso en la base de datos). Ningún sistema es perfecto: si ves algo
          raro, avísanos en <ContactEmail />.
        </p>
      </LegalSection>

      <LegalSection title="Cambios">
        <p>
          Si cambiamos esta política lo indicaremos aquí con su fecha y, si el cambio es importante,
          también dentro de la app. Lee también los{" "}
          <Link to="/terminos" className="text-primary font-medium">
            Términos de uso
          </Link>
          .
        </p>
      </LegalSection>
    </LegalPage>
  );
}
