# TEKU EDITOR: auditoria, mercado e plano

Atualizado em 30/12/2026, versão 1.7.0. Situação: ✅ pronto e testado · 🟡 parcial ou sem confirmação · ⬜ planejado.

## 1. Auditoria da versão 1.0

**Tecnologias.** TypeScript e React na interface; WebGL 2 para compor a imagem; WebCodecs (Mediabunny) para ler e gravar vídeo; mixer próprio em 48 kHz; RNNoise e Whisper locais; IndexedDB para projetos; Electron no Windows e Capacitor no Android.

**Arquitetura.** Um só código. `core` tem as regras da linha do tempo sem depender de tela, `engine` faz imagem e som, `ai` a inteligência local, `media` as diferenças entre plataformas e `ui` as telas. Prévia e exportação usam o mesmo compositor e o mesmo mixer.

**Problemas encontrados**

| Problema | Situação |
|---|---|
| Identidade provisória, sem relação com a marca | ✅ corrigido na 1.1 |
| Sem biblioteca: toda mídia importada ia direto para a linha do tempo | ✅ corrigido na 1.1 |
| Painéis fixos, só tema escuro, atalhos fixos | ✅ corrigido na 1.1 |
| Cor limitada a controles simples, sem máscaras | ✅ corrigido na 1.1 |
| Vídeos 4K pesados são reproduzidos do original, sem proxy | ⬜ etapa 4 |
| Em telas baixas, o botão Exportar ficava fora da janela | ✅ corrigido na 1.1 |
| Em aparelhos lentos a prévia engasgava: o som era pedido um trecho por vez | ✅ corrigido na 1.2 |
| Só um clipe podia ser selecionado por vez | ✅ corrigido na 1.2 |
| H.264 no Android depende do codificador do aparelho; não testado em celular físico | 🟡 aguarda teste |
| Instalador sem certificado; chave do APK é pública | 🟡 decisão do dono do projeto |

## 2. Estudo de mercado

Refeito em 27/12/2026, às 20h40. Preços e planos mudam; confira nas fontes.

### O que mudou

O Premiere para Android saiu em 22/09/2026, grátis, sem anúncio nem marca d'água, com exportação em 4K, legendas e limpeza de áudio. O Edits, do Instagram, também é grátis e sem marca d'água. **Ser grátis e sem marca d'água deixou de ser diferencial sozinho.**

| Editor | Por que escolhem | Onde perde pessoas | Situação do TEKU |
|---|---|---|---|
| CapCut | Rápido, modelos prontos, efeitos da moda, sincronia com a batida | Recursos que eram grátis viraram Pro; bloqueio na hora de exportar | Sem bloqueio. Faltam modelos, batida e biblioteca |
| Premiere para Android | Marca forte, 4K grátis, modelos do YouTube | Exige Android 13 e 5 GB de RAM; no lançamento faltavam keyframes, recorte, batida e continuar no computador | Android 8+, keyframes, recorte e projeto que abre no computador |
| Edits (Instagram) | Grátis, músicas do Instagram | Só celular; exige conta do Instagram | Sem conta, com versão para computador |
| VN | Grátis, sem marca d'água | Sem ênfase em IA local | Comparável no básico |
| KineMaster, InShot, PowerDirector | Fáceis no toque | Marca d'água no plano grátis | Sem marca d'água |
| DaVinci Resolve | Cor e som de cinema | Difícil para iniciantes; IA avançada só no Studio | Mais simples, menos profundo |
| Premiere Pro, Filmora | Completos no computador | Assinatura; créditos de IA | Sem assinatura, menos recursos |

Numa análise independente de 900 avaliações negativas do CapCut no Google Play dos EUA (julho a setembro de 2026) que citavam cobrança, 26% reclamavam de recurso bloqueado e 7,8% de exportação bloqueada. Câmera lenta, animações, extrair áudio, filtros e 1080p estavam entre os mais citados. Todos são livres no TEKU. É uma amostra só de reclamações: mostra o motivo da irritação, não a opinião da maioria.

### Por que alguém escolheria o TEKU

1. **O mesmo projeto no celular e no Windows**, por um arquivo `.teku`, sem conta nem nuvem.
2. **Funciona sem internet**, com legendas, ruído e corte de silêncios feitos no aparelho. O vídeo não sai do celular.
3. **Nada é bloqueado no final.** O que aparece na tela pode ser exportado.
4. **Roda em celulares que o Premiere não aceita** (Android 8 ou mais novo). Falta comprovar em aparelhos modestos de verdade.
5. **Em português do Brasil desde o início.**

### Por que alguém ainda não escolheria

- Não há modelos prontos, figurinhas, músicas nem efeitos sonoros. (Batida, curva de velocidade e recorte de fundo entraram na 1.4.)
- Instalar é difícil: exige conta no GitHub, um `.zip` e aceitar avisos de segurança. Não está na Play Store.
- Ninguém conhece a marca, não há tutoriais e faltam testes em celulares variados.

### Público sugerido

Quem faz **edits de música, jogos e anime e vídeos curtos no celular, e quer terminar no computador**. É um grupo que sente o bloqueio do CapCut e precisa de keyframes, camadas e controle fino, onde o TEKU já é forte.

Fontes: [Premiere no Android](https://thenextweb.com/news/adobe-premieres-free-mobile-video-editor-arrives-on-android), [Premiere, teste](https://www.techradar.com/pro/ive-gone-hands-on-with-adobe-premieres-new-free-android-app-heres-what-its-like-to-use-and-why-free-comes-with-a-catch), [CapCut, avaliações](https://unstar.app/blog/capcut-everything-is-pro-now-cant-export-reviews-2026), [CapCut, planos](https://pixflow.net/blog/capcut-2026-update/), [Edits](https://www.tbsnews.net/node/1207581), [apps para Android](https://www.techrepublic.com/article/news-best-video-editing-apps-android-2026/), [Resolve grátis x Studio](https://davinciresolveclub.com/davinci-resolve-free-version-features/), [Filmora](https://filmora.wondershare.com/shop).

## 3. Recursos por categoria

**Essenciais.** ✅ Corte, trilhas, camadas, chroma key, recorte, opacidade, congelar, inverter, velocidade, keyframes, transições, áudio completo, textos, SRT, legendas, exportação de 480p a 4K, biblioteca de mídia, histórico, salvamento e recuperação, seleção de vários clipes, copiar e colar.

**Profissionais.** ✅ Máscaras (retângulo, oval, metade, faixa), curvas RGB, LUT .cube, exposição, filtros próprios, marcadores, qualidade da prévia, predefinições de exportação, taxa do áudio, atalhos configuráveis. 🟡 H.265 (depende do aparelho, não confirmado). ✅ Curva de velocidade. ⬜ Proxy, estabilização, multicâmera.

**Inteligência artificial.** ✅ Legendas em português, remoção de ruído, corte de silêncios (detector de fala), detecção de cenas (análise de imagem, sem rede neural) e melhoria de voz (remoção de ruído mais tratamento de áudio). 🟡 Modelo de legendas "Preciso" (não testado). ✅ Remoção de fundo. ⬜ Reenquadramento, seguir objeto.

**Diferenciais.** ✅ IA local sem créditos, galeria de transições animada com os próprios clipes, projeto `.teku` entre Windows e Android, capítulos do YouTube a partir dos marcadores.

## 4. Etapas

1. ✅ **Identidade e interface.** Logotipo oficial em ícones, abertura, início, Sobre e instalador; azul, ciano e roxo; barra superior; biblioteca, marcadores e histórico; temas; escala; painéis ajustáveis; atalhos.
2. ✅ **Imagem e cor.** Máscaras, curvas, LUT, exposição, filtros próprios.
3. ✅ **Edição rápida.** Corte de silêncios com conferência na linha do tempo, detecção de cenas, melhoria de voz, volume igualado (LUFS), seleção de vários clipes, copiar e colar.
   Na 1.3: o **+** entre clipes abre uma galeria animada com 26 transições.
4. ✅ **Ritmo (1.4).** Batida da música, cortes encaixados, montagem por número de batidas, efeitos que disparam na batida, marcadores, curva de velocidade com 6 formas prontas e velocidade na batida.
5. ✅ **Pronto para usar (1.4 e 1.5).** 87 fontes livres; 8 modelos prontos e modelos do usuário, com troca de textos e mídias; 63 figurinhas e formas próprias com cor e texto editáveis; 35 efeitos sonoros e 5 trilhas criados por cálculo.
6. ✅ **Uso mais simples (1.5).** Busca de ferramentas por nome ou por uso, favoritas no topo, dicas de uma só vez, projeto de exemplo e botões de corte maiores no celular.
7. ✅ **Biblioteca de efeitos e transições (1.6).** 109 efeitos em 10 categorias e 90 transições em 7, com busca, favoritos, "Em alta" e prévia sobre o próprio vídeo.
8. ⬜ **Seguir objeto e enquadrar sozinho.** Texto, figurinha ou desfoque que acompanha um objeto; vídeo deitado vira vertical sem perder a pessoa.
9. ⬜ **Edição leve em 4K.** Cópias leves para editar, originais na exportação. Medido na 1.4: pular em um 4K levou de 1 a 1,5 s sem placa de vídeo.
10. ⬜ **Movimento profissional.** Curvas livres entre keyframes e desfoque de movimento.
11. ⬜ **Depois.** Voz a partir de texto, separar voz e música, estabilizar, várias câmeras, escolher com um toque o objeto a recortar.
12. ⬜ **Instalação segura e Google Play. Por decisão do dono do projeto, fica por último,** com o aplicativo terminado. Inclui chave de assinatura própria (hoje é uma chave de teste pública), página de download e cadastro de desenvolvedor verificado, que o Google passa a exigir de todos os aplicativos em 2027. Trocar a chave obriga a reinstalar: avisar os usuários para exportar os projetos em `.teku` antes.

**Fora do plano por enquanto:** sincronização na nuvem, porque exige servidor, contas e custo mensal. O arquivo `.teku` cobre a troca entre aparelhos.

## Decisões técnicas da 1.4

**Remover fundo.** Modelos avaliados com fotos reais, por licença, qualidade e tempo:

| Modelo | Licença | Tamanho | Decisão |
|---|---|---|---|
| RMBG-2.0 (BRIA) | Só uso não comercial | grande | Descartado pela licença |
| RobustVideoMatting | GPL-3.0 | 15 MB | Descartado: obrigaria a abrir o aplicativo na mesma licença |
| BiRefNet tiny | MIT | 224 MB | Pesado demais para celular |
| ISNet (DIS) | Apache-2.0 | 178 MB | Ótimo, mas dobraria o tamanho do aplicativo |
| silueta | Apache-2.0 | 44 MB | Pior que o U²-Net leve nas fotos testadas |
| **MODNet** | Apache-2.0 | 13 MB | **Usado para pessoas** (melhor cabelo e borda) |
| **U²-Net leve** | Apache-2.0 | 4,6 MB | **Usado para objetos e animais** |

A máscara é calculada uma vez, firmada entre quadros e guardada junto do projeto; prévia e exportação só a leem. A borda é refinada na placa de vídeo com a cor do quadro em resolução cheia. A placa de vídeo só faz a análise quando dá o mesmo resultado que o processador e é mais rápida; sem ela, vários quadros são analisados em paralelo.

Limites: cenas com vários objetos podem confundir o modo Objeto; fios soltos de cabelo e transparências saem aproximados; clipes longos demoram em celulares sem placa compatível.

**Fontes.** Só arquivos OFL-1.1 e Apache-2.0; a compilação falha se entrar outra licença. As licenças acompanham o aplicativo (Sobre › Licenças). **Arial e Impact são proprietárias** e não podem ser distribuídas: no lugar entram Arimo (mesmas medidas da Arial) e Anton ou League Gothic (peso e uso parecidos com a Impact). Quem tem a licença pode carregar o arquivo em Usar minha fonte.

## Decisões técnicas da 1.5

- **Nada de terceiros em figurinhas, sons e trilhas.** Os desenhos são receitas em SVG (`src/engine/art.ts`) e os sons são sintetizados na hora (`src/engine/synth.ts`). Não há licença a pagar nem risco de reivindicação por gravação alheia, e o aplicativo quase não cresce. As trilhas já vêm com as batidas marcadas.
- **Modelo é um projeto com espaços.** `src/core/template.ts` guarda cortes, velocidade, efeitos, textos e sons, e solta as mídias. Vídeo curto demais desacelera até a metade para não sair do ritmo; se ainda faltar, o clipe encurta.
- **As prévias dos modelos são vídeos reais** gerados pelo próprio motor: `node scripts/demos.mjs` depois de mudar `src/ui/ready.ts`.
- **Nada foi retirado.** As ferramentas continuam na mesma ordem para quem não escolher favoritas.

## Biblioteca de efeitos e transições (1.6)

Pesquisa de 29/12/2026. O que mais se repete nas fontes, e o que os outros cobram:

| Onde é pago ou destaque | O que é | No TEKU |
|---|---|---|
| Boris FX Sapphire (US$ 545 por ano) | Brilho, halação, riscos, raios, tremor, pixels escorridos, blocos, prisma, rastros, queima de filme | Brilho suave, Halação, Riscos anamórficos, Raios de luz, Impacto, Pixels escorridos, Blocos quebrados, Prisma, Rastro, Queima de filme |
| Red Giant Universe (assinatura) | VHS, holograma, filme antigo, retícula, troca de canal, cubo, dobra | VHS, Holograma, Super 8, Quadrinhos, Trocar de canal, Cubo, Sanfona |
| DaVinci Resolve Studio | Halação, reflexo e desfoque de lente, miniatura, rastro, lápis, dano analógico, visor | Halação, Reflexo de lente, Desfoque de lente, Miniatura, Rastro, Lápis, Sinal ruim, Visor de câmera |
| CapCut e listas de tendência de 2026 | Zoom e chicote, RGB, clarão, giro, luz vazada, tremor, desfoque | Zoom explosivo, cinco Chicotes, RGB separado, Flash de câmera, Giro veloz, Prisma de luz, Impacto |
| Pacotes de transição (Envato, Motion Array) | Papel rasgado, vidro canelado, tinta, retícula, TV antiga | Papel rasgado, Vidro canelado, Tinta na água, Bolinhas, Fita VHS, TV desligando |

Fóruns de editores repetem o mesmo conselho: escolher um estilo e usar com moderação. Por isso existe a aba **Em alta** e as clássicas continuam na biblioteca.

Fontes: [Sapphire](https://www.borisfx.com/products/sapphire/), [Universe](https://help.maxon.net/rg/en-us/Content/html/universe-tools-locator.html), [Resolve: grátis e Studio](https://beginnersapproach.com/davinci-resolve-effects/), [transições do CapCut em 2026](https://www.capcut.com/help/capcut-transitions), [tendências](https://capsapk.com/trending-capcut-transitions-2026/), [efeitos de 2026](https://arwriterai.com/en/blog/best-capcut-effects-transitions-boost-views-2026/), [Motion Array](https://motionarray.com/premiere-pro-templates/transitions/), [Alight Motion](https://alight-studio-refresh.lovable.app/alight-motion-effects-free-presets).

**Decisões técnicas**

- **Tudo é fórmula própria** (`src/engine/fx.ts` e `src/engine/trans.ts`). Nenhuma imagem, vídeo, código ou predefinição de terceiros.
- **Um programa de placa de vídeo por recurso, compilado só quando entra no projeto.** A biblioteca pode crescer sem pesar em quem não usa. Os 17 efeitos e as 26 transições antigos têm a mesma aparência, mas também foram separados: o programa único das transições não cabia no compilador do Android de teste ("memory exhausted").
- **Os cartões usam o mesmo motor da exportação** (`src/engine/sampler.ts`), com tempo máximo por quadro para não travar celulares.
- **Rastro, Rastro de luz, Fantasma colorido e Quadros travados** guardam o quadro anterior. Só aparecem tocando e no arquivo final.
- **Luz piscando:** nada passa de 3 piscadas por segundo na velocidade normal, e o painel avisa. Aumentar a velocidade passa desse limite.
- Para conferir o visual: `node scripts/mostruario.mjs fx` ou `tr`.
- **Correção de cor na exportação:** quando a marcação de cor do arquivo falta ou está incompleta, prévia e exportação escolhiam padrões diferentes, e os tons mudavam. Corrigido em `videoTrack` (`src/media/assets.ts`) e testado.

## Correções da auditoria: proteger a edição (1.6.1)

- ✅ Legendas, camadas e marcadores seguem o ponto do vídeo a que pertencem ao aparar, mudar a velocidade, congelar, excluir, inserir e reordenar. Legendas de um trecho excluído saem com ele, com aviso.
- ✅ Trilha bloqueada resiste a teclado, painel, importação e exclusão da trilha.
- ✅ "Juntar" explica quais ajustes são diferentes em vez de descartá-los.
- ✅ Keyframes são mantidos ao levar uma camada para a trilha principal.
- ✅ "Localizar" funciona no Windows, no Android e no navegador, sem reabrir o editor e sem perder o Desfazer.
- ✅ A limpeza automática não toca em mídia que está sendo importada.

## Correções da auditoria: arquivo final, precisão, acabamento e recursos profissionais (1.7.0)

- ✅ Vídeo exportado na faixa de cor padrão (BT.709 limitada). O quadro é convertido para YUV na placa de vídeo, em `Compositor.pack`.
- ✅ HDR: prévia e arquivo usam a mesma conversão. ✅ Limitador de som com leitura antecipada, sem distorção.
- ✅ Vídeo pronto não se perde se a cópia para a galeria falhar: fica guardado e a tela inicial oferece salvar de novo.
- ✅ Cortes de um quadro; velocidade, transições e importação sempre em quadros inteiros. ✅ Efeito dividido continua de onde parou.
- ✅ Som separado fica ligado ao vídeo (`syncLinks`), com corte em L e J. ✅ Narração desconta os atrasos e pode ser descartada.
- ✅ Android: legendas com até 3 reconhecedores em paralelo, aplicativo reabre se o motor da tela cair, aviso de andamento.
- ✅ Ajustes animados com curva livre, copiar ajustes, grupos, exportar só um trecho, clipes pelo teclado.
- ✅ Modelos de IA conferidos por impressão digital (`scripts/modelos.json`). Ações divididas por assunto em `src/ui/acts`.
- ⬜ Assinatura própria e certificado do Windows: última etapa, antes de publicar.
