import Link from "next/link";
import { LegalPage } from "@/components/legal-page";
import { HomeBrandLink, linkClass } from "@/components/legal-links";
import { RETENTION_DAYS } from "@/lib/privacy";
import { PRIVACY_EMAIL } from "@/lib/site";

/** Data da última mudança desta política (`AAAA-MM-DD`). */
const UPDATED_AT = "2026-12-31";

const AccountLink = () => (
  <Link href="/conta" className={linkClass}>
    Sua conta
  </Link>
);

const MailLink = () => (
  <a href={`mailto:${PRIVACY_EMAIL}`} className={linkClass}>
    {PRIVACY_EMAIL}
  </a>
);

/**
 * Lista de dados: o que é, para quê, a base legal (LGPD) e por quanto tempo fica. Em lista, e
 * não em tabela, para caber no celular sem rolar para o lado.
 */
const DataList = ({ label, rows }: { label: string; rows: [string, string, string, string][] }) => (
  <ul aria-label={label} className="flex flex-col gap-3">
    {rows.map(([data, purpose, basis, time]) => (
      <li key={data} className="rounded-2xl border border-border p-4">
        <p className="font-semibold">{data}</p>
        <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="font-semibold">Para quê</dt>
          <dd className="min-w-0">{purpose}</dd>
          <dt className="font-semibold">Base legal</dt>
          <dd className="min-w-0">{basis}</dd>
          <dt className="font-semibold">Por quanto tempo</dt>
          <dd className="min-w-0">{time}</dd>
        </dl>
      </li>
    ))}
  </ul>
);

const RETENTION = `${RETENTION_DAYS} dias depois que a mesa fecha (ou, se ninguém fechar a mesa, ${RETENTION_DAYS} dias depois de cada um ser escrito); depois o nome vira "Cliente" e o resto é apagado`;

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
          <>
            <p>
              O Pede Aí é o sistema que o restaurante usa para receber pedidos pela mesa. Ele é mantido por{" "}
              <strong>Diego Natalo</strong>, que responde pelas contas dos donos de restaurante (é o controlador desses
              dados, nos termos da LGPD).
            </p>
            <p>
              Os dados das mesas e da equipe são de <strong>cada restaurante</strong>: ele decide como usá-los (é o
              controlador), e o Pede Aí os guarda para o restaurante e não os usa para mais nada (é o operador). Veja
              também os{" "}
              <Link href="/termos" className={linkClass}>
                termos de uso
              </Link>
              .
            </p>
          </>
        ),
      },
      {
        id: "cliente",
        title: "Se você pediu pela mesa",
        content: (
          <>
            <DataList
              label="Dados de quem pede pela mesa"
              rows={[
                [
                  "Nome ou apelido da comanda e quantas pessoas estão nela",
                  "saber de quem é cada pedido e fazer a conta de cada um",
                  "execução do serviço que você pediu (art. 7º, V)",
                  RETENTION,
                ],
                [
                  'Observações dos itens (como "sem cebola") e recados ao garçom',
                  "levar o pedido certo e atender o chamado",
                  "execução do serviço que você pediu (art. 7º, V)",
                  RETENTION,
                ],
                [
                  "Pedidos, valores, horários, divisão da conta e motivo dos cancelamentos",
                  "fechar a conta e os números do restaurante",
                  "execução do serviço e legítimo interesse do restaurante (art. 7º, V e IX)",
                  "até o restaurante ser excluído, sem nada que identifique você depois do prazo acima",
                ],
              ]}
            />
            <p>
              Não pedimos CPF, telefone nem e-mail. Nas observações e nos recados, escreva só o que o restaurante precisa
              para o pedido: eles ficam pelo mesmo prazo do nome.
            </p>
            <p>
              <strong>Quem vê o seu nome:</strong> a equipe do restaurante e quem está na mesma mesa (entrou com o
              código dela), que vê o nome de cada comanda, quantas pessoas estão nela e se já foi paga. Os pedidos e os
              recados de cada comanda só aparecem para ela e para a equipe. O restaurante pode baixar o relatório do
              período com os nomes das comandas; essa cópia fica com ele, fora do Pede Aí, e quem responde por ela é o
              restaurante.
            </p>
          </>
        ),
      },
      {
        id: "restaurante",
        title: "Se você é dono ou trabalha no restaurante",
        content: (
          <>
            <DataList
              label="Dados do dono e da equipe"
              rows={[
                [
                  "Nome, e-mail e senha do dono (a senha só embaralhada, como hash), a versão dos termos aceita e quando",
                  "entrar na conta e cuidar dos restaurantes",
                  "execução de contrato (art. 7º, V)",
                  "até a conta ser excluída",
                ],
                [
                  "IP e navegador de cada login do dono",
                  "manter você conectado com segurança",
                  "legítimo interesse (segurança, art. 7º, IX)",
                  "até você sair ou até 7 dias sem uso; a sessão vencida é apagada automaticamente",
                ],
                [
                  "Links de confirmar o e-mail e de trocar a senha",
                  "confirmar que o e-mail é seu",
                  "execução de contrato (art. 7º, V)",
                  "vencem em 24 horas (confirmação) ou 1 hora (senha) e são apagados automaticamente depois disso",
                ],
                [
                  "Cadastro que nunca confirmou o e-mail",
                  "deixar a pessoa confirmar depois",
                  "execução de contrato (art. 7º, V)",
                  "apagado automaticamente depois de 7 dias",
                ],
                [
                  "Nome, papel e PIN de cada pessoa da equipe (o PIN só como uma chave derivada), e quem fez cada ação",
                  "entrar nas telas da equipe e acompanhar o serviço",
                  "execução do serviço e legítimo interesse do restaurante (art. 7º, V e IX)",
                  'até o gerente remover a pessoa (botão "Remover", depois de desativar) ou o restaurante ser excluído; o registro das ações fica só com um código, sem o nome',
                ],
                [
                  "Endereço de avisos no celular de quem ativou os avisos",
                  "avisar a equipe de pedidos e chamados",
                  "legítimo interesse do restaurante (art. 7º, IX)",
                  "até desativar os avisos, sair da tela do garçom, trocar o PIN, o dono sair de todos os aparelhos, a pessoa ser desativada ou removida da equipe, ou o restaurante ser excluído; 12 horas depois de a pessoa entrar, os avisos param até ela entrar de novo",
                ],
              ]}
            />
            <p>
              O endereço dos <strong>avisos no celular</strong> é do serviço de notificações do próprio navegador (do
              Google, da Apple ou da Mozilla, conforme o aparelho, e pode ficar fora do Brasil). O aviso pode levar a
              mesa, o item, o <strong>nome da comanda e o recado do cliente</strong>: vai criptografado até o aparelho,
              então esse serviço não lê o conteúdo, mas ele pode aparecer na tela bloqueada de quem recebe.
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
            equipe (no total e contra cada pessoa), as chamadas ao login das contas e as consultas públicas ao cardápio,
            à situação da mesa e aos nomes do login da equipe, com base no legítimo interesse
            (segurança). Nessas contagens o IP nunca é guardado: ele vira uma chave embaralhada (HMAC), junto com o
            número de tentativas ou consultas e o início da janela. As contagens cuja janela começou há mais de um dia são apagadas
            automaticamente. Além disso, sem IP, o cadastro de cada pessoa da equipe guarda quantos PINs errados seguidos
            houve no nome dela, só para o gerente ver: esse número não trava o login e volta a zero quando ela acerta o
            PIN ou o gerente a destrava ou gera um PIN novo. Também contamos quantas mudanças
            são feitas por minuto, pelo código interno da conta, da pessoa da equipe ou da comanda, sem nome nem IP:
            essas contagens são apagadas no mesmo prazo.
          </p>
        ),
      },
      {
        id: "cookies",
        title: "Cookies",
        content: (
          <>
            <p>
              Usamos <strong>só os cookies necessários</strong> para o sistema funcionar. Não usamos cookies de
              propaganda, rastreamento ou estatística de visitas, e o site não guarda nada no armazenamento do
              navegador. Todos são <code>HttpOnly</code> (os scripts da página não leem) e só vão para este site.
            </p>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                <code>pede-ai-customer</code>: mantém o cliente na mesa e nas comandas dele, e guarda as das
                últimas mesas em que ele esteve, para o caso de voltar. Dura até 12 horas; a mesa que fecha sai dele.
              </li>
              <li>
                <code>pede-ai-staff</code>: mantém a pessoa da equipe na tela em que entrou com o PIN. Dura até 12 horas
                ou até ela sair.
              </li>
              <li>
                <code>better-auth.session_token</code>: mantém o dono conectado na conta. Dura até ele sair ou até 7
                dias sem uso.
              </li>
            </ul>
          </>
        ),
      },
      {
        id: "onde",
        title: "Onde os dados ficam e com quem compartilhamos",
        content: (
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong>Vercel</strong> (Vercel Inc., Estados Unidos): hospedagem do site. O servidor que lê e grava roda
              em São Paulo. A Vercel registra dados técnicos de acesso (IP, navegador e página pedida, inclusive os links
              dos e-mails) para entregar o site e evitar abusos. A empresa e parte desses registros ficam nos{" "}
              <strong>Estados Unidos</strong> (transferência internacional, LGPD, art. 33).
            </li>
            <li>
              <strong>Neon</strong> (Neon Inc., Estados Unidos): o banco de dados Postgres onde fica tudo o que esta
              página descreve, na região de <strong>São Paulo</strong>. A empresa fica nos{" "}
              <strong>Estados Unidos</strong> (transferência internacional, LGPD, art. 33). A conexão é sempre
              criptografada.
            </li>
            <li>
              <strong>Resend</strong>: entrega os e-mails da conta do dono (o link para confirmar o e-mail e o de trocar
              a senha). Recebe só o <strong>e-mail do dono</strong> e o conteúdo dessas mensagens, e trata esses
              dados nos <strong>Estados Unidos</strong> (transferência internacional, LGPD, art. 33). O Pede Aí não
              manda propaganda nem newsletter, e clientes e equipe não recebem e-mail.
            </li>
            <li>
              <strong>Serviço de avisos do navegador</strong> (Google, Apple ou Mozilla): só para quem da equipe ativa
              os avisos no celular, como descrito acima.
            </li>
          </ul>
        ),
      },
      {
        id: "direitos",
        title: "Seus direitos",
        content: (
          <>
            <p>
              Pela LGPD (art. 18), você pode pedir para confirmar, ver, corrigir, levar ou apagar seus dados.
            </p>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                <strong>Dono:</strong> em <AccountLink /> você corrige o nome, baixa um arquivo com a conta e tudo dos
                seus restaurantes (&quot;Baixar meus dados&quot;) e exclui um restaurante ou a conta inteira, na hora.
                Para trocar o e-mail da conta, escreva para o contato abaixo.
              </li>
              <li>
                <strong>Equipe:</strong> fale com o gerente do restaurante, que pode desativar e remover o seu cadastro
                na tela da equipe.
              </li>
              <li>
                <strong>Cliente:</strong> fale com o restaurante, que tem acesso às comandas e responde pelos dados
                delas.
              </li>
            </ul>
            <p>
              Para o que o sistema não faz sozinho, ou se o restaurante não responder, escreva para <MailLink />;
              respondemos em até 15 dias.
            </p>
          </>
        ),
      },
      {
        id: "mudancas",
        title: "Mudanças",
        content: <p>Quando esta página mudar, a data no topo muda junto.</p>,
      },
    ]}
  />
);
