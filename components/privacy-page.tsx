import Link from "next/link";
import { LegalPage } from "@/components/legal-page";
import { HomeBrandLink, linkClass } from "@/components/legal-links";
import { RETENTION_DAYS } from "@/lib/privacy";
import { PRIVACY_EMAIL } from "@/lib/site";

/** Data da última mudança desta política (`AAAA-MM-DD`). */
const UPDATED_AT = "2026-12-08";

const AccountLink = () => (
  <Link href="/conta" className={linkClass}>
    Sua conta
  </Link>
);

/** Política de privacidade em linguagem simples (LGPD). */
export const PrivacyPage = () => (
  <LegalPage
    header={<HomeBrandLink />}
    title="Privacidade"
    summary="O que o Pede Aí guarda, quem consegue ler, por quanto tempo e como apagar."
    updatedAt={UPDATED_AT}
    sections={[
      {
        id: "quem",
        title: "Quem é quem",
        content: (
          <p>
            O Pede Aí é o sistema que o restaurante usa para receber pedidos pela mesa. <strong>Cada restaurante</strong>{" "}
            decide como usar os dados das mesas dele (é o controlador, nos termos da LGPD); o Pede Aí guarda esses dados
            para o restaurante e não os usa para mais nada (é o operador). Veja também os{" "}
            <Link href="/termos" className={linkClass}>
              termos de uso
            </Link>
            .
          </p>
        ),
      },
      {
        id: "cliente",
        title: "Se você pediu pela mesa",
        content: (
          <>
            <p>
              Guardamos <strong>o nome ou apelido</strong> que você digitou na comanda, quantas pessoas estão nela, o que
              foi pedido (com as observações, como &quot;sem cebola&quot;), os recados ao garçom e os valores da conta.
              Isso serve para levar o pedido certo e fazer a conta de cada um.
            </p>
            <p>
              Não pedimos CPF, telefone nem e-mail. Seu celular guarda um cookie que mantém você na mesa por até 12 horas.
            </p>
            <p>
              <strong>{RETENTION_DAYS} dias depois que a mesa fecha</strong>, o nome da comanda vira &quot;Cliente&quot; e
              as observações e recados são apagados. Ficam só os valores e horários, sem identificar ninguém, para os
              números do restaurante.
            </p>
          </>
        ),
      },
      {
        id: "restaurante",
        title: "Se você é dono ou trabalha no restaurante",
        content: (
          <>
            <p>
              A conta do dono tem <strong>nome, e-mail e senha</strong>, além da versão dos termos de uso que ele aceitou
              e quando. A senha é guardada só embaralhada (hash), e ninguém consegue lê-la. Cada pessoa da equipe tem
              nome, papel e um PIN, que também é guardado só como uma chave derivada. Cada ação da equipe fica
              registrada com quem fez, para o restaurante acompanhar o serviço.
            </p>
            <p>
              Se alguém da equipe ativa os <strong>avisos no celular</strong>, guardamos o endereço que o navegador
              fornece para entregar as notificações. Esse endereço é do serviço de notificações do próprio navegador
              (do Google, da Apple ou da Mozilla, conforme o aparelho, e pode ficar fora do Brasil). O aviso
              pode levar a mesa, o item, o <strong>nome da comanda e o recado do cliente</strong>: vai criptografado
              até o aparelho, então esse serviço não lê o conteúdo, mas ele pode aparecer na tela bloqueada de quem
              recebe.
              Desativar os avisos apaga esse endereço, e ele também some quando a pessoa sai da equipe ou o restaurante é excluído.
            </p>
            <p>
              O dono pode <strong>excluir um restaurante ou a conta inteira</strong> a qualquer momento, em{" "}
              <AccountLink />. Cardápio, mesas, equipe, pedidos e números saem do banco na hora e não voltam. Cópias
              podem continuar por um tempo no histórico de recuperação da Neon e em cópias de segurança feitas para
              manutenção.
            </p>
          </>
        ),
      },
      {
        id: "quem-consegue-ler",
        title: "Quem consegue ler",
        content: (
          <>
            <p>No sistema, cada restaurante vê só os próprios dados.</p>
            <p>
              Fora dele, <strong>quem mantém o Pede Aí</strong> (Diego Natalo) administra o banco e a hospedagem e
              tecnicamente consegue ler o que está guardado, como nomes das comandas, pedidos, observações e recados. Os
              dados <strong>não têm criptografia de ponta a ponta</strong>. Senhas e PINs não ficam guardados em texto.
            </p>
          </>
        ),
      },
      {
        id: "seguranca",
        title: "Proteção contra abusos",
        content: (
          <p>
            Para barrar abusos, contamos por endereço de internet (IP) os códigos de mesa errados, os PINs errados da
            equipe (no total e contra cada pessoa) e as chamadas ao login das contas. Nessas contagens o IP nunca é
            guardado: ele vira uma chave embaralhada (HMAC), junto com o número de tentativas e o início da janela. A
            limpeza diária apaga as contagens cuja janela começou há mais de um dia. Além disso, sem IP, cada mesa
            aberta conta os próprios códigos errados, e cada pessoa da equipe tem no cadastro os PINs errados seguidos
            e até quando está travada; essa contagem volta a zero quando ela acerta o PIN ou o gerente a destrava ou gera um PIN novo. Já
            no <strong>login do dono</strong>, cada sessão guarda o IP e o navegador usados, que podem ficar no banco
            até a conta ser excluída.
          </p>
        ),
      },
      {
        id: "cookies",
        title: "Cookies",
        content: (
          <p>
            Usamos <strong>só os cookies necessários</strong> para o sistema funcionar: o da mesa (cliente), o da equipe
            (PIN) e o da conta do dono. Não usamos cookies de propaganda, rastreamento ou estatística de visitas.
          </p>
        ),
      },
      {
        id: "onde",
        title: "Onde os dados ficam",
        content: (
          <>
            <p>
              O site roda na <strong>Vercel</strong>, que registra dados técnicos de acesso (como IP e navegador) para
              entregar o site, e os dados ficam num banco Postgres da <strong>Neon</strong>, em São Paulo. O servidor
              que lê e grava também roda em São Paulo, mas as duas empresas são estrangeiras e podem tratar dados fora
              do Brasil (transferência internacional, LGPD, art. 33). A conexão é
              sempre criptografada (HTTPS).
            </p>
            <p>
              O <strong>Resend</strong> entrega os e-mails da conta do dono: o link para confirmar o e-mail e o link
              para trocar a senha. Ele recebe só o <strong>nome e o e-mail do dono</strong> e o conteúdo dessas
              mensagens, e trata esses dados nos <strong>Estados Unidos</strong> (transferência internacional, LGPD,
              art. 33). O Pede Aí não manda propaganda nem newsletter, e clientes e equipe não recebem e-mail.
            </p>
          </>
        ),
      },
      {
        id: "direitos",
        title: "Seus direitos",
        content: (
          <>
            <p>
              Pela LGPD, você pode pedir para ver, corrigir ou apagar seus dados. Se você pediu pela mesa, fale com o
              restaurante: ele tem acesso às comandas. Se você é dono, faça isso direto em <AccountLink />.
            </p>
            <p>
              Dúvidas sobre esta página:{" "}
              <a href={`mailto:${PRIVACY_EMAIL}`} className={linkClass}>
                {PRIVACY_EMAIL}
              </a>
              .
            </p>
          </>
        ),
      },
    ]}
  />
);
