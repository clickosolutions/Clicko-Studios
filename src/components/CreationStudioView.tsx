import React from 'react';
import { ClickoLoader } from './ClickoLoader';
import {
  PenTool,
  Layers,
  Plus,
  Trash2,
  Eye,
  Heart,
  MessageCircle,
  Bookmark,
  Share2,
  Gauge,
} from 'lucide-react';
import { PostFormat, SocialPlatform, Post, CarouselSlide, ClickScoreBreakdown } from '../types';
import { useOperations } from '../context/OperationsContext';
import { klicPageScope, useKlicPageDetails } from '../klic/pageContext';
import { useGovernance } from '../context/GovernanceContext';
import { useOffers } from '../context/OfferContext';
import { KlicSymbol } from './KlicSymbol';

interface CreationStudioViewProps {
  onSavePost: (newPost: Partial<Post>) => void;
}

function calculateClickScore(title: string, copy: string, audience: string, ctaPresent: boolean, slidesCount: number, hasContext: boolean): ClickScoreBreakdown {
  const hook = Math.min(98, title.trim().length >= 24 ? 88 : 68);
  const clarity = copy.trim().length >= 180 && copy.trim().length <= 900 ? 90 : 76;
  const differentiation = hasContext ? 86 : 70;
  const audienceFit = audience.trim().length > 18 ? 91 : 72;
  const objectiveFit = hasContext ? 92 : 74;
  const cta = ctaPresent ? 90 : 58;
  const retention = slidesCount >= 3 || copy.includes('\n') ? 87 : 69;
  const brandConsistency = hasContext ? 94 : 78;
  const total = Math.round((hook + clarity + differentiation + audienceFit + objectiveFit + cta + retention + brandConsistency) / 8);
  const strengths = [hook >= 85 ? 'Hook específico e legível' : '', audienceFit >= 85 ? 'Boa adequação ao público' : '', brandConsistency >= 90 ? 'Consistente com o contexto da marca' : ''].filter(Boolean);
  const improvements = [cta < 80 ? 'Deixe o próximo passo mais explícito' : '', retention < 80 ? 'Crie uma progressão mais clara entre blocos' : '', differentiation < 80 ? 'Adicione um ponto de vista próprio da marca' : ''].filter(Boolean);
  return { total, hook, clarity, differentiation, audienceFit, objectiveFit, cta, retention, brandConsistency, strengths, improvements };
}

export const CreationStudioView: React.FC<CreationStudioViewProps> = ({
  onSavePost,
}) => {
  const { contextSnapshot, activeWorkspace, activeClient, activeCampaign, studioHandoff, connectedAccounts } = useOperations();
  const { environmentMode, currentUser, subscription } = useGovernance();
  const { openOffer } = useOffers();
  const isPersonal = environmentMode === 'personal';
  const isCollaborator = currentUser?.role === 'collaborator';
  const [copyTool, setCopyTool] = React.useState('Publicações');
  useKlicPageDetails('create-copy', klicPageScope(activeWorkspace.id, activeClient?.id), {
    view: copyTool,
    selected: activeCampaign ? { kind: 'campanha', id: activeCampaign.id } : undefined,
  });
  const [selectedFormat, setSelectedFormat] = React.useState<PostFormat>('carousel');
  const [selectedPlatform, setSelectedPlatform] = React.useState<SocialPlatform>('instagram');
  const [postTitle, setPostTitle] = React.useState('5 Pilares do Crescimento Digital');
  const [topicPrompt, setTopicPrompt] = React.useState('A importância de usar automação com IA nas mídias sociais');
  const [tone, setTone] = React.useState('Profissional, inovador e persuasivo');
  const [targetAudience, setTargetAudience] = React.useState('Líderes de marketing e empreendedores');
  const [copyText, setCopyText] = React.useState(
    'A automação inteligente não substitui a criatividade humana — ela impulsiona.\n\nQuando você centraliza o planejamento, criação e agendamento em uma única plataforma, sua equipe economiza até 15h semanais.\n\nQual o seu maior desafio ao criar conteúdo hoje?'
  );
  const [hashtags, setHashtags] = React.useState<string[]>([
    '#MarketingDigital',
    '#IA',
    '#Produtividade',
    '#SaaS',
  ]);
  const [slides, setSlides] = React.useState<CarouselSlide[]>([
    {
      slideNumber: 1,
      headline: '5 Pilares do Crescimento Digital em 2026',
      text: 'Como equipes de alto desempenho economizam tempo e multiplicam alcance.',
    },
    {
      slideNumber: 2,
      headline: '1. Centralização Unificada',
      text: 'Elimine a dispersão entre 10 abas diferentes.',
    },
    {
      slideNumber: 3,
      headline: '2. Tom de Voz Consistente',
      text: 'Oriente a KLIC com as diretrizes e o público exatos da sua marca.',
    },
  ]);
  const [activeSlideIndex, setActiveSlideIndex] = React.useState(0);
  const [isGenerating, setIsGenerating] = React.useState(false);
  const [generationError, setGenerationError] = React.useState('');
  const [publicationError, setPublicationError] = React.useState('');
  const [previewImageUrl] = React.useState(
    'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=800&q=80'
  );
  const appliedHandoff = React.useRef<string | undefined>(undefined);

  React.useEffect(() => {
    if (!studioHandoff || appliedHandoff.current === studioHandoff.id) return;
    appliedHandoff.current = studioHandoff.id;
    setSelectedFormat(studioHandoff.format);
    setPostTitle(studioHandoff.title);
    setTopicPrompt(`${studioHandoff.objective}\n\nÂngulo: ${studioHandoff.angle}`);
    setTargetAudience(activeClient?.audience || targetAudience);
    setTone(activeClient?.toneOfVoice || tone);
    setCopyText(`${studioHandoff.hook}\n\n${studioHandoff.angle}. Desenvolva esta mensagem de forma clara, útil e coerente com o objetivo da campanha.\n\n${studioHandoff.cta}`);
  }, [studioHandoff?.id, activeClient?.id]);

  const clickScore = React.useMemo(() => calculateClickScore(
    postTitle, copyText, targetAudience,
    /comente|acesse|conheça|saiba|fale|comece|agende|clique|conversa/i.test(copyText),
    selectedFormat === 'carousel' ? slides.length : 1,
    Boolean(activeCampaign || studioHandoff || contextSnapshot.revision),
  ), [postTitle, copyText, targetAudience, selectedFormat, slides.length, activeCampaign?.id, studioHandoff?.id, contextSnapshot.revision]);

  const formatsList: { id: PostFormat; label: string; platformDefault: SocialPlatform }[] = [
    { id: 'carousel', label: 'Carrossel', platformDefault: 'instagram' },
    { id: 'reels', label: 'Reels / TikTok', platformDefault: 'instagram' },
    { id: 'post', label: 'Publicação estática', platformDefault: 'instagram' },
    { id: 'story', label: 'Histórias', platformDefault: 'instagram' },
    { id: 'youtube-short', label: 'YouTube Shorts', platformDefault: 'youtube' },
    { id: 'thread', label: 'Sequência / X', platformDefault: 'x' },
    { id: 'newsletter', label: 'Boletim informativo', platformDefault: selectedPlatform },
    { id: 'vsl', label: 'Roteiro VSL / Anúncio', platformDefault: 'youtube' },
  ];

  const handleGenerateAICopy = async (optimize = false) => {
    setIsGenerating(true);
    setGenerationError('');
    try {
      const res = await fetch('/api/ai/generate-copy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform: selectedPlatform,
          format: selectedFormat,
          topic: optimize ? `Otimize este conteúdo com base no Click Score, preservando a ideia central: ${topicPrompt}\n\nTexto atual: ${copyText}` : topicPrompt,
          tone,
          targetAudience,
          contextProfile: contextSnapshot,
          clientContext: activeClient,
          strategyContext: activeCampaign,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Não foi possível gerar o conteúdo agora.');
      if (data.copy) setCopyText(data.copy);
      if (data.hashtags) setHashtags(data.hashtags);
      if (data.slides && data.slides.length > 0) setSlides(data.slides);
    } catch (err) {
      setGenerationError(err instanceof Error ? err.message : 'Não foi possível gerar o conteúdo agora.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleOptimizeContent = () => {
    if (environmentMode === 'company' && subscription?.planId === 'solo') {
      const shown = openOffer({
        context: 'premium_feature',
        targetPlanId: 'team',
        featureLabel: 'a otimização avançada de conteúdo',
        source: 'creation-studio.optimize',
        reason: 'Este recurso usa a camada avançada de colaboração e automação do ambiente.',
      });
      if (shown) return;
    }
    void handleGenerateAICopy(true);
  };

  const handleAddSlide = () => {
    const nextNum = slides.length + 1;
    setSlides([
      ...slides,
      {
        slideNumber: nextNum,
        headline: `Novo Slide ${nextNum}`,
        text: 'Insira o texto complementar aqui...',
      },
    ]);
    setActiveSlideIndex(slides.length);
  };

  const handleRemoveSlide = (index: number) => {
    if (slides.length <= 1) return;
    const newSlides = slides.filter((_, i) => i !== index);
    setSlides(newSlides);
    setActiveSlideIndex(Math.max(0, index - 1));
  };

  const handleSaveDraft = (status: Post['status']) => {
    const authorizedAccount = connectedAccounts.find((account) => account.platform === selectedPlatform && account.connected && account.connectionStatus === 'connected' && account.permissions?.some((permission) => /publicar/i.test(permission)));
    if (status === 'published' && !authorizedAccount) {
      setPublicationError(`A publicação no ${selectedPlatform} exige uma conta autorizada com permissão de publicação. O conteúdo não foi marcado como publicado.`);
      return;
    }
    setPublicationError('');
    onSavePost({
      title: postTitle,
      platform: selectedPlatform,
      format: selectedFormat,
      copy: copyText,
      hashtags,
      slides: selectedFormat === 'carousel' ? slides : undefined,
      imageUrl: previewImageUrl,
      status,
      scheduledAt: new Date(Date.now() + 86400000).toISOString(),
      author: currentUser?.name || (isPersonal ? 'Criador Solo' : 'Estúdio de Criação'),
      aiScore: clickScore.total,
      clickScoreBreakdown: clickScore,
      clientId: activeClient?.id,
    });
  };

  return (
    <div className="mx-auto max-w-[1500px] space-y-5 p-5">
      {/* Header & Format Selector Bar */}
      <div className="clicko-studio-actionbar flex flex-col justify-between gap-4 border-b border-white/[0.06] pb-5 md:flex-row md:items-center">
        <div>
          <div className="flex items-center gap-2">
            <PenTool className="w-5 h-5 text-[#FF7F50]" />
            <h2 className="text-xl font-bold tracking-tight text-white">
              {isPersonal ? 'Estúdio de Criação Pessoal' : 'Estúdio de Criação Universal'}
            </h2>
          </div>
          <p className="text-xs text-[#808080] mt-0.5">
            {isPersonal
              ? 'Crie livremente; publicação e agendamento respeitam as contas realmente autorizadas'
              : 'Crie conteúdos com governança corporativa e fluxo de aprovação'}
          </p>
        </div>

        <div className="clicko-studio-actions flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => handleSaveDraft('draft')}
            className="rounded-lg border border-white/10 bg-white/[0.04] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-white/[0.07]"
          >
            Salvar Rascunho
          </button>

          {isPersonal ? (
            <>
              <button
                type="button"
                onClick={() => handleSaveDraft('published')}
                className="rounded-lg bg-[#FF7F50] px-4 py-2 text-xs font-semibold text-[#000000] transition-colors hover:bg-[#F28500]"
              >
                Publicar Imediatamente
              </button>
              <button
                type="button"
                onClick={() => handleSaveDraft('scheduled')}
                className="rounded-lg border border-white/10 bg-white/[0.06] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-white/10"
              >
                Agendar internamente
              </button>
            </>
          ) : isCollaborator ? (
            <button
              type="button"
              onClick={() => handleSaveDraft('pending_approval')}
              className="rounded-lg border border-[#F28500]/25 bg-[#F28500]/15 px-4 py-2 text-xs font-semibold text-[#F28500] transition-colors hover:bg-[#F28500]/20"
            >
              Enviar para Aprovação
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => handleSaveDraft('published')}
                className="rounded-lg bg-[#FF7F50] px-4 py-2 text-xs font-semibold text-[#000000] transition-colors hover:bg-[#F28500]"
              >
                Publicar Imediatamente
              </button>
              <button
                type="button"
                onClick={() => handleSaveDraft('scheduled')}
                className="rounded-lg border border-white/10 bg-white/[0.06] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-white/10"
              >
                Aprovar & agendar internamente
              </button>
            </>
          )}
        </div>
      </div>

      {generationError && <div role="alert" className="rounded-lg border border-[#F28500]/20 bg-[#F28500]/[0.06] px-4 py-3 text-[9px] text-[#F28500]">{generationError}</div>}
      {publicationError && <div role="alert" className="rounded-lg border border-[#F28500]/20 bg-[#F28500]/[0.06] px-4 py-3 text-[9px] text-[#F28500]">{publicationError}</div>}

      <div className="rounded-xl border border-white/[0.06] bg-[rgba(128,128,128,0.14)] p-3.5">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#808080]">Ferramentas de Redação</span>
          <span className="text-[10px] font-mono font-bold text-[#FF7F50]">Biblioteca de Prompts Conectada</span>
        </div>
        <div className="flex gap-2 overflow-x-auto custom-scrollbar pb-1">
          {[
            'Publicações',
            'Legendas',
            'Texto de vendas',
            'E-mail',
            'Artigo',
            'Página de captura',
            'SEO',
            'Chamada para ação',
            'Marcadores',
            'Roteiros',
            'Tradução',
            'Correção',
            'Reescrita',
          ].map((tool) => (
            <button
              key={tool}
              type="button"
              onClick={() => {
                setCopyTool(tool);
                setTopicPrompt(`${tool}: ${topicPrompt.replace(/^[^:]+:\s*/, '')}`);
              }}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                copyTool === tool
                  ? 'bg-[#FF7F50] font-semibold text-[#000000]'
                  : 'border border-white/[0.06] bg-white/[0.02] text-[#808080] hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              {tool}
            </button>
          ))}
        </div>
      </div>

      {/* Format Tabs Bar */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 custom-scrollbar">
        {formatsList.map((f) => (
          <button
            key={f.id}
            onClick={() => {
              setSelectedFormat(f.id);
              setSelectedPlatform(f.platformDefault);
            }}
            className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
              selectedFormat === f.id
                ? 'border border-[#FF7F50] bg-[#FF7F50] font-semibold text-[#000000]'
                : 'bg-[rgba(128,128,128,0.14)] text-[#808080] hover:text-white border border-white/[0.06]'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Studio Workspace Grid */}
      <section className="clicko-score-panel grid gap-4 rounded-xl border border-white/[0.06] bg-[#000000] p-4 md:grid-cols-[150px_minmax(0,1fr)_auto] md:items-center">
        <div className="flex items-center gap-3"><span className="relative grid h-14 w-14 place-items-center rounded-full border border-[#F28500]/25 bg-[#F28500]/[0.06]"><Gauge className="absolute h-8 w-8 text-[#F28500]/20" /><strong className="relative text-lg text-white">{clickScore.total}</strong></span><div><span className="text-[8px] font-semibold uppercase tracking-[0.16em] text-[#F28500]">Click Score</span><p className="mt-1 text-[8px] text-[#808080]">Leitura da peça</p></div></div>
        <div className="grid gap-3 sm:grid-cols-2"><div><span className="text-[8px] uppercase text-[#808080]">O que está forte</span><p className="mt-1 text-[9px] leading-relaxed text-[rgba(255,255,255,0.72)]">{clickScore.strengths[0] || 'Estrutura pronta para refinamento.'}</p></div><div><span className="text-[8px] uppercase text-[#808080]">Próximo ajuste</span><p className="mt-1 text-[9px] leading-relaxed text-[rgba(255,255,255,0.72)]">{clickScore.improvements[0] || 'A peça está equilibrada; refine apenas o ritmo.'}</p></div></div>
        <button onClick={handleOptimizeContent} disabled={isGenerating} className="flex items-center justify-center gap-2 rounded-lg border border-[#FF7F50]/25 bg-[#FF7F50]/[0.07] px-4 py-2.5 text-[9px] font-semibold text-[#FF7F50] disabled:opacity-40"><KlicSymbol className="h-4 w-4" />Otimizar conteúdo</button>
      </section>

      {/* Studio Workspace Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Left Col: Content Inputs & AI Copywriter */}
        <div className="space-y-4 rounded-xl border border-white/[0.06] bg-[rgba(128,128,128,0.14)] p-4">
          <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
            <span className="text-xs font-bold text-white flex items-center gap-1.5">
              Redação com a KLIC e parâmetros
            </span>
            <button
              onClick={() => handleGenerateAICopy()}
              disabled={isGenerating}
              className="flex items-center gap-1.5 rounded-lg bg-[#FF7F50] px-3.5 py-1.5 text-xs font-semibold text-[#000000] transition-colors hover:bg-[#F28500] disabled:opacity-50"
            >
              {isGenerating ? (
                <>
                  <ClickoLoader size="tiny" label="Escrevendo conteúdo" /> Escrevendo...
                </>
              ) : (
                <>
                  Escrever com a KLIC
                </>
              )}
            </button>
          </div>

          <div className="space-y-4 text-xs">
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Título Interno do Projeto</label>
              <input
                type="text"
                value={postTitle}
                onChange={(e) => setPostTitle(e.target.value)}
                className="w-full bg-[#000000] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#FF7F50] focus:ring-1 focus:ring-[#FF7F50] transition"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Tópico ou Ideia do Conteúdo</label>
              <textarea
                value={topicPrompt}
                onChange={(e) => setTopicPrompt(e.target.value)}
                rows={2}
                className="w-full bg-[#000000] border border-white/[0.08] rounded-xl p-3 text-xs text-white focus:outline-none focus:border-[#FF7F50] focus:ring-1 focus:ring-[#FF7F50] resize-none transition"
                placeholder="Descreva o objetivo do conteúdo..."
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-white mb-1.5">Tom de Voz</label>
                <input
                  type="text"
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  className="w-full bg-[#000000] border border-white/[0.08] rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-[#FF7F50] transition"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-white mb-1.5">Plataforma Alvo</label>
                <select
                  value={selectedPlatform}
                  onChange={(e) => setSelectedPlatform(e.target.value as SocialPlatform)}
                  className="w-full bg-[#000000] border border-white/[0.08] rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-[#FF7F50] transition"
                >
                  <option value="instagram">Instagram</option>
                  <option value="tiktok">TikTok</option>
                  <option value="youtube">YouTube</option>
                  <option value="pinterest">Pinterest</option>
                  <option value="threads">Threads</option>
                  <option value="x">X (Twitter)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Texto gerado e editável</label>
              <textarea
                value={copyText}
                onChange={(e) => setCopyText(e.target.value)}
                rows={6}
                className="w-full bg-[#000000] border border-white/[0.08] rounded-xl p-3 text-xs text-white focus:outline-none focus:border-[#FF7F50] font-sans leading-relaxed resize-y transition"
              />
            </div>

            {/* Carousel Slide Builder (when format is carousel) */}
            {selectedFormat === 'carousel' && (
              <div className="p-4 rounded-xl bg-white/[0.02] border border-white/5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[rgba(255,255,255,0.88)] flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-[#FF7F50]" /> Slides do Carrossel ({slides.length})
                  </span>
                  <button
                    onClick={handleAddSlide}
                    className="px-2.5 py-1 rounded-lg bg-[#FF7F50]/20 text-[#FF7F50] hover:bg-[#FF7F50]/30 text-[11px] font-bold flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Slide
                  </button>
                </div>

                <div className="flex gap-2 overflow-x-auto pb-1">
                  {slides.map((_slide, idx) => (
                    <button
                      key={idx}
                      onClick={() => setActiveSlideIndex(idx)}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold shrink-0 ${
                        activeSlideIndex === idx
                          ? 'bg-[#FF7F50] text-white'
                          : 'bg-white/[0.03] text-white/40 hover:text-white'
                      }`}
                    >
                      Slide {idx + 1}
                    </button>
                  ))}
                </div>

                {slides[activeSlideIndex] && (
                  <div className="space-y-2 pt-2 border-t border-white/5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] uppercase font-bold text-white/40">
                        Editando Slide {activeSlideIndex + 1}
                      </span>
                      {slides.length > 1 && (
                        <button
                          onClick={() => handleRemoveSlide(activeSlideIndex)}
                          className="text-[#FF7F50] hover:text-[#FF7F50] text-[10px] flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" /> Excluir
                        </button>
                      )}
                    </div>

                    <input
                      type="text"
                      value={slides[activeSlideIndex].headline}
                      onChange={(e) => {
                        const updated = [...slides];
                        updated[activeSlideIndex].headline = e.target.value;
                        setSlides(updated);
                      }}
                      className="w-full bg-white/[0.03] border border-white/5 rounded-lg p-2 text-xs text-[rgba(255,255,255,0.88)] focus:outline-none"
                      placeholder="Título do slide"
                    />

                    <textarea
                      value={slides[activeSlideIndex].text}
                      onChange={(e) => {
                        const updated = [...slides];
                        updated[activeSlideIndex].text = e.target.value;
                        setSlides(updated);
                      }}
                      rows={2}
                      className="w-full bg-white/[0.03] border border-white/5 rounded-lg p-2 text-xs text-[rgba(255,255,255,0.88)] focus:outline-none resize-none"
                      placeholder="Texto complementar do slide"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Col: Live Social Preview Card */}
        <div className="space-y-4 flex flex-col">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[rgba(255,255,255,0.88)] flex items-center gap-1.5">
              <Eye className="w-4 h-4 text-[#FF7F50]" /> Visualização em Tempo Real ({selectedPlatform})
            </span>
            <span className="text-[10px] text-white/40">Simulação fiel da interface</span>
          </div>

          {/* Social Card Mockup */}
          <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-white/[0.06] bg-[rgba(128,128,128,0.14)] p-4">
            <div className="w-full max-w-sm bg-[#000000] border border-white/10 rounded-xl overflow-hidden shadow-xl shadow-black/40">
              {/* Mockup Header */}
              <div className="p-3 border-b border-white/5 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-[#FF7F50]/30 border border-[#FF7F50]/40 flex items-center justify-center text-xs font-bold text-[#FF7F50]">
                    NX
                  </div>
                  <div>
                    <div className="text-xs font-bold text-[rgba(255,255,255,0.88)]">Clicko Studio</div>
                    <div className="text-[10px] text-white/40">Patrocinado • Agora</div>
                  </div>
                </div>
                <span className="text-xs text-white/30">•••</span>
              </div>

              {/* Mockup Visual Stage */}
              <div className="relative aspect-square bg-black flex items-center justify-center p-6 text-center border-b border-white/5 overflow-hidden">
                <img
                  src={previewImageUrl}
                  alt="Prévia"
                  className="absolute inset-0 w-full h-full object-cover opacity-30"
                  referrerPolicy="no-referrer"
                />

                <div className="relative z-10 space-y-3 max-w-xs">
                  {selectedFormat === 'carousel' && slides[activeSlideIndex] ? (
                    <>
                      <div className="text-xs font-bold uppercase text-[#FF7F50] tracking-wider">
                        Slide {activeSlideIndex + 1} / {slides.length}
                      </div>
                      <h3 className="text-base font-extrabold text-white leading-tight">
                        {slides[activeSlideIndex].headline}
                      </h3>
                      <p className="text-xs text-[#FFFFFF]/72 line-clamp-3">
                        {slides[activeSlideIndex].text}
                      </p>
                    </>
                  ) : (
                    <>
                      <h3 className="text-base font-extrabold text-white leading-tight">
                        {postTitle}
                      </h3>
                      <p className="text-xs text-[#FFFFFF]/72 line-clamp-3">
                        {copyText.slice(0, 120)}...
                      </p>
                    </>
                  )}
                </div>

                {selectedFormat === 'carousel' && slides.length > 1 && (
                  <div className="absolute bottom-3 left-0 right-0 flex justify-center gap-1.5 z-20">
                    {slides.map((_, idx) => (
                      <span
                        key={idx}
                        className={`w-1.5 h-1.5 rounded-full ${
                          idx === activeSlideIndex ? 'bg-[#FF7F50] w-3' : 'bg-white/30'
                        } transition-all`}
                      ></span>
                    ))}
                  </div>
                )}
              </div>

              {/* Mockup Actions & Copy */}
              <div className="p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between text-[#FFFFFF]/72">
                  <div className="flex items-center gap-3">
                    <Heart className="w-4 h-4 hover:text-[#FF7F50] cursor-pointer" />
                    <MessageCircle className="w-4 h-4 hover:text-[#FF7F50] cursor-pointer" />
                    <Share2 className="w-4 h-4 hover:text-[#FF7F50] cursor-pointer" />
                  </div>
                  <Bookmark className="w-4 h-4 hover:text-[#F28500] cursor-pointer" />
                </div>

                <div className="text-[11px] text-[#FFFFFF]/72 leading-normal line-clamp-3 whitespace-pre-wrap">
                  <strong className="text-[rgba(255,255,255,0.88)]">clickostudio</strong> {copyText}
                </div>

                <div className="flex flex-wrap gap-1 text-[10px] text-[#FF7F50] font-medium pt-1">
                  {hashtags.map((h, i) => (
                    <span key={i}>{h}</span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
