# TEKU EDITOR: auditoria, mercado e plano

Atualizado em 27/12/2026, versão 1.2.0. Situação: ✅ pronto e testado · 🟡 parcial ou sem confirmação · ⬜ planejado.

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

Consulta feita em 27/12/2026. Preços mudam; confira nas fontes.

| Editor | Ponto forte | Limite para o usuário | O que o TEKU aproveita |
|---|---|---|---|
| Premiere | Máscara de objeto por IA, curvas, máscaras de forma | Assinatura | Máscaras e curvas ✅; máscara de pessoa ⬜ |
| DaVinci Resolve | Cor e áudio de cinema, versão grátis forte | Magic Mask, redução de ruído e outras IAs só no Studio (US$ 295) | LUT e curvas ✅; ruído por IA grátis ✅ |
| Filmora | Fácil, muitos efeitos, curvas, LUT, multicâmera | Marca d'água no grátis; várias IAs gastam créditos | Facilidade ✅; IA sem créditos ✅ |
| CapCut | Redes sociais, modelos, legendas rápidas | Fontes divergem sobre as legendas no plano grátis; 4K é pago | Legendas ilimitadas ✅; 4K sem cobrança ✅ |
| KineMaster | Edição por toque muito clara | Marca d'água e anúncios no grátis | Organização por camadas ✅ |
| PowerDirector | Modelos e efeitos prontos | Marca d'água no grátis | Predefinições por rede social ✅ |

**Indispensáveis em todos:** corte rápido, várias trilhas, texto e legendas, transições, áudio, cor básica e exportação para redes. **Diferenciais que pesam hoje:** legendas automáticas, remoção de ruído, máscara de pessoa e corte de silêncios.

**Espaço do TEKU:** IA no próprio aparelho, sem marca d'água, sem créditos e com o mesmo projeto no computador e no celular.

Fontes: [CapCut](https://bigvu.tv/blog/capcut-free-vs-pro-what-2026s-restructure-gives-you/), [CapCut, preços](https://pixflow.net/blog/?p=94087), [Resolve grátis x Studio](https://davinciresolveclub.com/davinci-resolve-free-version-features/), [Resolve 21](https://www.videomaker.com/news/davinci-resolve-21-launches-early-with-massive-ai-upgrades/), [Premiere](https://helpx.adobe.com/premiere-pro/using/whats-new.html), [Filmora](https://filmora.wondershare.com/shop), [Filmora, recursos](https://filmora.wondershare.com/shop/buy/buy-mac-video-editor-na.html), [KineMaster](https://kinemaster.com/blog/Video-app-price-comparison), [PowerDirector](https://www.cyberlink.com/blog/the-top-video-editors/1290/best-free-video-editor).

## 3. Recursos por categoria

**Essenciais.** ✅ Corte, trilhas, camadas, chroma key, recorte, opacidade, congelar, inverter, velocidade, keyframes, transições, áudio completo, textos, SRT, legendas, exportação de 480p a 4K, biblioteca de mídia, histórico, salvamento e recuperação, seleção de vários clipes, copiar e colar.

**Profissionais.** ✅ Máscaras (retângulo, oval, metade, faixa), curvas RGB, LUT .cube, exposição, filtros próprios, marcadores, qualidade da prévia, predefinições de exportação, taxa do áudio, atalhos configuráveis. 🟡 H.265 (depende do aparelho, não confirmado). ⬜ Proxy, estabilização, curva de velocidade, multicâmera.

**Inteligência artificial.** ✅ Legendas em português, remoção de ruído, corte de silêncios (detector de fala), detecção de cenas (análise de imagem, sem rede neural) e melhoria de voz (remoção de ruído mais tratamento de áudio). 🟡 Modelo de legendas "Preciso" (não testado). ⬜ Remoção de fundo, reenquadramento, sugestões.

**Diferenciais.** ✅ IA local sem créditos, sem marca d'água, projeto `.teku` entre Windows e Android, capítulos do YouTube a partir dos marcadores.

## 4. Etapas

1. ✅ **Identidade e interface.** Logotipo oficial em ícones, abertura, início, Sobre e instalador; azul, ciano e roxo; barra superior; biblioteca, marcadores e histórico; temas; escala; painéis ajustáveis; atalhos.
2. ✅ **Imagem e cor.** Máscaras, curvas, LUT, exposição, filtros próprios.
3. ✅ **Edição rápida.** Corte de silêncios com conferência na linha do tempo, detecção de cenas, melhoria de voz, volume igualado (LUFS), seleção de vários clipes, copiar e colar.
4. ⬜ **Projetos pesados.** Proxy, cache de prévia, curva de velocidade.
5. ⬜ **IA de imagem.** Remoção de fundo e reenquadramento automático. Exige modelo maior e teste em celulares reais.
6. ⬜ **Avançado.** Estabilização, modelos de projeto, multicâmera.

**Fora do plano por enquanto:** sincronização na nuvem, porque exige servidor, contas e custo mensal. O arquivo `.teku` cobre a troca entre aparelhos.
