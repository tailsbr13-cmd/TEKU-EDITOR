<img src="public/logo.webp" width="140" alt="TEKU EDITOR">

# TEKU EDITOR

Editor de vídeo multitrilha para **Windows (.exe)** e **Android (.apk)**, com um único código para as duas versões. Tudo é processado no aparelho: não há assinatura, conta nem envio de arquivos.

## Baixar

Abra **Actions › Compilar TEKU EDITOR**, entre na execução mais recente e baixe em *Artifacts*:

- `TEKU-EDITOR-Windows`: instalador `.exe` (Windows 10/11, 64 bits)
- `TEKU-EDITOR-Android`: `.apk` (Android 8 ou mais novo, com Android System WebView atualizado)

O GitHub entrega cada arquivo dentro de um `.zip`. O instalador ainda não tem certificado digital pago, então o Windows mostra “O Windows protegeu o computador”: escolha **Mais informações › Executar assim mesmo**. No Android, permita instalar apps desta fonte.

## Desenvolver

```bash
npm ci
npm run models      # baixa o modelo de fala (uma vez)
npm run build && npx vite preview   # no navegador
npm run desktop     # Windows/Linux, janela do Electron
npm run dist:win    # gera o instalador em release/
npm run android:sync && cd android && ./gradlew assembleRelease
```

O estado de cada recurso, a auditoria e as próximas etapas estão em [docs/PLANO.md](docs/PLANO.md).

O logotipo oficial é `brand/logo-oficial.png`. `python3 scripts/icons.py` gera ícones, abertura e imagens do instalador a partir dele, sem alterar o desenho.

## Organização

| Pasta | Conteúdo |
|---|---|
| `src/core` | Projeto, linha do tempo, keyframes, SRT. Funções puras, sem tela |
| `src/engine` | Compositor WebGL 2, player, mixer de áudio, exportação (WebCodecs), inversão |
| `src/ai` | Remoção de ruído (RNNoise) e legendas (Whisper) |
| `src/media` | Importação, armazenamento, banco de dados e diferenças entre plataformas |
| `src/ui` | Telas em React |
| `electron` / `android` | Aplicativo de Windows / Android |
| `brand` | Logotipo oficial |
| `tests` | Testes unitários e ponta a ponta |

A prévia e a exportação usam o mesmo compositor e o mesmo mixer. Para criar um efeito, acrescente um item em `src/engine/fx.ts`; para uma transição, em `src/engine/trans.ts`. Cada um traz nome, categoria e fórmula, e aparece sozinho na biblioteca. Confira o visual com `node scripts/mostruario.mjs fx` ou `tr`. Filtros ficam em `src/engine/looks.ts`.

## Testes

```bash
npm test
node tests/e2e/make-media.mjs && node tests/e2e/run.mjs web   # requer ffmpeg e Chrome; --ia inclui legendas
```

Os testes ponta a ponta operam a interface, exportam vídeos e conferem quadros, cores, duração e som com `ffprobe`.

## Assinatura do Android

`android/teku-dev.keystore` é uma chave **de desenvolvimento, pública**: mantém a mesma assinatura entre versões para que atualizar não apague projetos. Antes de distribuir para outras pessoas, crie uma chave privada e cadastre os segredos `TEKU_KEYSTORE_BASE64`, `TEKU_KEYSTORE_PASSWORD`, `TEKU_KEY_ALIAS` e `TEKU_KEY_PASSWORD` no repositório. Quem já instalou com a chave antiga precisará exportar os projetos (`.teku`) antes de trocar.

## Componentes de terceiros

Mediabunny (MPL-2.0), RNNoise (BSD), Whisper (MIT) com Transformers.js (Apache-2.0) e ONNX Runtime (MIT), Electron, Capacitor, React (MIT), ícones Lucide (ISC), fontes do Google Fonts (OFL/Apache). O instalador de Windows inclui o executável FFmpeg (GPL-3.0), usado apenas para converter formatos antigos.
