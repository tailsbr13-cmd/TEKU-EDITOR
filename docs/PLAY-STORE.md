# Publicar o TEKU EDITOR na Google Play

## 1. Criar a chave (uma única vez)

No computador com Windows:

1. Na página do projeto no GitHub, toque em **Code › Download ZIP** e extraia a pasta.
2. Abra a pasta extraída, clique na barra de endereço, digite `powershell` e aperte Enter.
3. Execute `powershell -ExecutionPolicy Bypass -File scripts\criar-chave.ps1`. Se faltar o Java, o próprio programa diz como instalar.
4. Crie uma senha longa. Ela não aparece enquanto você digita.

A chave fica em **Documentos › TEKU-chave**. Guarde uma cópia de `teku.keystore` em outro lugar e a senha separada dela. Nunca envie nenhum dos dois por conversa, e-mail ou formulário.

## 2. Entregar a chave à máquina que monta o aplicativo

No GitHub: **Settings › Secrets and variables › Actions › New repository secret**. Crie dois segredos:

| Nome | Conteúdo |
| --- | --- |
| `TEKU_KEYSTORE_BASE64` | todo o texto do arquivo `para-o-github.txt` |
| `TEKU_KEYSTORE_PASSWORD` | a senha que você criou |

Depois apague `para-o-github.txt`. A próxima montagem traz o arquivo **TEKU-EDITOR-Play-Store** (`.aab`), que é o que a loja recebe.

## 3. Abrir a conta de desenvolvedor

Em https://play.google.com/console. A taxa é de US$ 25, paga uma vez, e o Google confere a sua identidade com documento.

Contas pessoais criadas depois de 13/11/2023 precisam fazer um teste fechado com pelo menos 12 pessoas inscritas por 14 dias seguidos antes de pedir a publicação.

## 4. Criar o aplicativo na loja

- Nome: TEKU EDITOR. Idioma: português (Brasil). Tipo: aplicativo, gratuito.
- Um aplicativo publicado como gratuito não pode virar pago depois.
- Em **Assinatura de apps**, aceite que o Google gere e guarde a chave principal. A sua passa a ser a chave de envio, que pode ser trocada se for perdida.

## 5. Formulários

| Formulário | Resposta |
| --- | --- |
| Política de privacidade | endereço de `docs/privacidade.md`, com o contato preenchido |
| Anúncios | não contém |
| Acesso ao app | tudo disponível, sem cadastro |
| Segurança dos dados | não coleta e não compartilha dados |
| Público-alvo | a partir de 13 anos |
| Serviço em primeiro plano | processamento de mídia: exportar vídeos e rodar as ferramentas de IA iniciadas pela pessoa. Pede um vídeo curto mostrando uma exportação |

## 6. Textos da loja

**Descrição curta:** Editor de vídeo completo, gratuito, sem anúncios e sem marca-d'água.

**Descrição completa:**

O TEKU EDITOR é um editor de vídeo com várias trilhas que funciona no seu aparelho, sem cadastro e sem enviar seus vídeos para a internet.

- Corte, junte, acelere e reorganize com precisão de um quadro
- 109 efeitos e 90 transições, com prévia sobre o seu próprio vídeo
- Textos animados, 87 fontes e figurinhas
- Legendas automáticas em português, feitas no próprio aparelho
- Remoção de fundo sem tela verde e redução de ruído da voz
- Cortes no ritmo da música, sons e trilhas próprios
- Ajustes de cor, curvas, LUTs, máscaras e chroma key
- Exportação em até 4K, conforme o aparelho

## 7. Imagens

Ícone de 512 × 512, imagem de destaque de 1024 × 500 e pelo menos 2 capturas de tela de celular.

## Antes de trocar a versão instalada

A versão da loja tem outra assinatura. Exporte cada projeto como `.teku`, desinstale a versão de teste e só então instale a nova.
