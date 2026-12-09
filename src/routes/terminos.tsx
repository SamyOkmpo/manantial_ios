import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ContactEmail,
  LEGAL,
  LegalList,
  LegalPage,
  LegalSection,
  LegalValue,
} from "@/components/legal/LegalParts";

// Términos de uso / EULA (dic. 2026). La App Store (norma 1.2) exige, para
// apps con contenido de usuarios, que se acepten unos términos con tolerancia
// CERO al contenido ofensivo, poder denunciar y bloquear, y que el
// responsable actúe en 24 h. La app pide aceptarlos antes del primer
// comentario (`accept_community_terms`).

export const Route = createFileRoute("/terminos")({
  head: () => ({
    meta: [
      { title: "Términos de uso · Manantial" },
      { name: "description", content: "Las reglas de uso de Manantial y de su comunidad." },
    ],
  }),
  component: TermsPage,
});

function TermsPage() {
  return (
    <LegalPage
      title="Términos de uso"
      subtitle="Las reglas para usar Manantial y convivir en su comunidad."
    >
      <LegalSection title="1. Aceptación">
        <p>
          Al usar Manantial (la web o la app) aceptas estos términos y la{" "}
          <Link to="/privacidad" className="text-primary font-medium">
            Política de privacidad
          </Link>
          . Para comentar en la comunidad te pediremos aceptarlos de forma expresa. Si no estás de
          acuerdo, no uses el servicio. Manantial lo ofrece <LegalValue value={LEGAL.owner} />.
        </p>
      </LegalSection>

      <LegalSection title="2. El servicio">
        <p>
          Manantial es una app gratuita para leer la Biblia, seguir un devocional diario, guardar
          notas y subrayados y compartir con una comunidad. Podemos cambiar, mejorar o retirar
          funciones con el tiempo.
        </p>
      </LegalSection>

      <LegalSection title="3. Tu cuenta">
        <p>
          Puedes usar la app sin cuenta. Si creas una, da datos reales, cuida tu contraseña y no
          suplantes a nadie. Eres responsable de lo que se haga con tu cuenta. Puedes eliminarla
          cuando quieras desde Perfil → Eliminar cuenta.
        </p>
      </LegalSection>

      <LegalSection title="4. Normas de la comunidad: tolerancia cero">
        <p>
          La comunidad es un lugar de respeto.{" "}
          <strong>No toleramos contenido ofensivo ni a quienes abusan de otras personas.</strong>{" "}
          Está prohibido publicar (en comentarios, nombre o foto de perfil):
        </p>
        <LegalList>
          <li>Insultos, acoso, amenazas o humillaciones a otras personas.</li>
          <li>
            Odio o discriminación por raza, origen, religión, sexo, orientación, discapacidad u otra
            condición.
          </li>
          <li>Contenido sexual, violento, o que promueva hacerse daño.</li>
          <li>Spam, publicidad, estafas o enlaces engañosos.</li>
          <li>Datos personales de otras personas sin su permiso.</li>
          <li>Cualquier cosa ilegal o que infrinja derechos de otros.</li>
        </LegalList>
        <p>
          Se puede hablar de la fe y no estar de acuerdo, siempre con respeto. Un filtro automático
          rechaza algunas palabras ofensivas, pero la responsabilidad de lo que publicas es tuya.
        </p>
      </LegalSection>

      <LegalSection title="5. Denunciar y bloquear">
        <p>
          En cada comentario y en cada perfil tienes <strong>Denunciar</strong> (elige el motivo) y{" "}
          <strong>Bloquear</strong>. Lo que denuncias deja de verse para ti en el momento. Bloquear
          a alguien oculta sus comentarios y avisos, y ninguno de los dos podrá enviar solicitudes
          de amistad al otro. Puedes desbloquear desde su perfil.
        </p>
        <p>
          También puedes escribirnos a <ContactEmail />.
        </p>
      </LegalSection>

      <LegalSection title="6. Qué hacemos con una denuncia">
        <p>
          Revisamos las denuncias <strong>en menos de 24 horas</strong>. Si el contenido infringe
          estas normas lo <strong>retiramos</strong> y, según la gravedad,{" "}
          <strong>expulsamos a quien lo publicó</strong>: ya no podrá participar en la comunidad.
          Podemos retirar contenido o suspender cuentas sin aviso previo cuando sea necesario para
          proteger a la comunidad.
        </p>
      </LegalSection>

      <LegalSection title="7. Respuestas de la inteligencia artificial">
        <p>
          «Explorar versículo» y «Buscar por idea» usan inteligencia artificial (Google Gemini). Sus
          respuestas se generan automáticamente y <strong>pueden contener errores</strong>: son una
          ayuda para el estudio, no una autoridad, y no sustituyen la lectura de la Biblia ni el
          consejo de tu iglesia o de un profesional. Si una respuesta te parece incorrecta u
          ofensiva, usa «Reportar respuesta».
        </p>
      </LegalSection>

      <LegalSection title="8. Textos bíblicos y licencias">
        <p>
          Cada traducción de la Biblia pertenece a sus titulares y se usa con su licencia o por
          estar en dominio público (los créditos están en Perfil → Acerca de). Puedes leerlas y
          compartir citas para uso personal y no comercial; no está permitido copiar, descargar de
          forma masiva ni redistribuir los textos con licencia. Algunas traducciones solo se leen
          con conexión por exigencia de su licencia.
        </p>
      </LegalSection>

      <LegalSection title="9. Propiedad de la app">
        <p>
          El diseño, el código, los devocionales y los demás contenidos propios de Manantial
          pertenecen a su responsable. Lo que tú escribes es tuyo; al publicarlo en la comunidad nos
          das permiso para mostrarlo dentro de Manantial mientras no lo borres.
        </p>
      </LegalSection>

      <LegalSection title="10. Sin garantías">
        <p>
          Manantial se ofrece «tal cual». Hacemos lo posible para que funcione bien y no pierdas
          nada, pero no garantizamos que esté siempre disponible ni libre de errores. En la medida
          que permita la ley, no respondemos de daños indirectos por su uso.
        </p>
      </LegalSection>

      <LegalSection title="11. App para iPhone">
        <p>
          Si usas la app descargada de la App Store, también se aplica el{" "}
          <a
            href="https://www.apple.com/legal/internet-services/itunes/dev/stdeula/"
            className="text-primary font-medium"
            target="_blank"
            rel="noreferrer"
          >
            contrato de licencia estándar de Apple (EULA)
          </a>
          . Estos términos son entre tú y el responsable de Manantial, no con Apple; Apple no es
          responsable de la app ni de su contenido ni de darle soporte.
        </p>
      </LegalSection>

      <LegalSection title="12. Cambios, ley y contacto">
        <p>
          Podemos actualizar estos términos; la fecha de arriba indica la última revisión y, si el
          cambio es importante, te lo diremos en la app. Se rigen por las leyes de la República de{" "}
          <LegalValue value={LEGAL.country} />. Dudas, denuncias o reclamaciones: <ContactEmail />.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
