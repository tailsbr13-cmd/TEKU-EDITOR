# TEKU EDITOR: auditoria, mercado e plano

Atualizado em 27/12/2026, versão 1.3.0. Situação: ✅ pronto e testado · 🟡 parcial ou sem confirmação · ⬜ planejado.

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

- Não há modelos prontos, figurinhas, músicas nem efeitos sonoros.
- Não sincroniza com a batida e não tem curva de velocidade, muito usadas em edits de música, jogos e anime.
- Não remove o fundo sem tela verde.
- Instalar é difícil: exige conta no GitHub, um `.zip` e aceitar avisos de segurança. Não está na Play Store.
- Ninguém conhece a marca, não há tutoriais e faltam testes em celulares variados.

### Público sugerido

Quem faz **edits de música, jogos e anime e vídeos curtos no celular, e quer terminar no computador**. É um grupo que sente o bloqueio do CapCut e precisa de keyframes, camadas e controle fino, onde o TEKU já é forte.

Fontes: [Premiere no Android](https://thenextweb.com/news/adobe-premieres-free-mobile-video-editor-arrives-on-android), [Premiere, teste](https://www.techradar.com/pro/ive-gone-hands-on-with-adobe-premieres-new-free-android-app-heres-what-its-like-to-use-and-why-free-comes-with-a-catch), [CapCut, avaliações](https://unstar.app/blog/capcut-everything-is-pro-now-cant-export-reviews-2026), [CapCut, planos](https://pixflow.net/blog/capcut-2026-update/), [Edits](https://www.tbsnews.net/node/1207581), [apps para Android](https://www.techrepublic.com/article/news-best-video-editing-apps-android-2026/), [Resolve grátis x Studio](https://davinciresolveclub.com/davinci-resolve-free-version-features/), [Filmora](https://filmora.wondershare.com/shop).

## 3. Recursos por categoria

**Essenciais.** ✅ Corte, trilhas, camadas, chroma key, recorte, opacidade, congelar, inverter, velocidade, keyframes, transições, áudio completo, textos, SRT, legendas, exportação de 480p a 4K, biblioteca de mídia, histórico, salvamento e recuperação, seleção de vários clipes, copiar e colar.

**Profissionais.** ✅ Máscaras (retângulo, oval, metade, faixa), curvas RGB, LUT .cube, exposição, filtros próprios, marcadores, qualidade da prévia, predefinições de exportação, taxa do áudio, atalhos configuráveis. 🟡 H.265 (depende do aparelho, não confirmado). ⬜ Proxy, estabilização, curva de velocidade, multicâmera.

**Inteligência artificial.** ✅ Legendas em português, remoção de ruído, corte de silêncios (detector de fala), detecção de cenas (análise de imagem, sem rede neural) e melhoria de voz (remoção de ruído mais tratamento de áudio). 🟡 Modelo de legendas "Preciso" (não testado). ⬜ Remoção de fundo, reenquadramento, sugestões.

**Diferenciais.** ✅ IA local sem créditos, galeria de transições animada com os próprios clipes, projeto `.teku` entre Windows e Android, capítulos do YouTube a partir dos marcadores.

## 4. Etapas

1. ✅ **Identidade e interface.** Logotipo oficial em ícones, abertura, início, Sobre e instalador; azul, ciano e roxo; barra superior; biblioteca, marcadores e histórico; temas; escala; painéis ajustáveis; atalhos.
2. ✅ **Imagem e cor.** Máscaras, curvas, LUT, exposição, filtros próprios.
3. ✅ **Edição rápida.** Corte de silêncios com conferência na linha do tempo, detecção de cenas, melhoria de voz, volume igualado (LUFS), seleção de vários clipes, copiar e colar.
   Na 1.3: o **+** entre clipes abre uma galeria animada com 26 transições.
4. ⬜ **Ritmo.** Detectar a batida da música, criar marcadores, alinhar cortes à batida e curva de velocidade dentro do clipe. Maior ganho para o público sugerido.
5. ⬜ **Pronto para usar.** Modelos de projeto salvos pelo usuário, figurinhas e formas próprias, efeitos sonoros livres de direitos, estilos de legenda animada.
6. ⬜ **Fácil de instalar.** Página de download direto, chave privada, depois Google Play. Não é recurso de edição, mas é o que mais impede novos usuários.
7. ⬜ **IA de imagem.** Remoção de fundo sem tela verde e reenquadramento automático. Exige testes em celulares reais.
8. ⬜ **Projetos pesados e avançado.** Proxy 4K, cache de prévia, estabilização, multicâmera.

**Fora do plano por enquanto:** sincronização na nuvem, porque exige servidor, contas e custo mensal. O arquivo `.teku` cobre a troca entre aparelhos.
