import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { doc, updateDoc, increment, addDoc, writeBatch, arrayRemove, arrayUnion, collection } from 'firebase/firestore';
import { db } from '../config/firebase';
import propriedadesData from '../data/propriedades.json';
import toast from 'react-hot-toast';
import type { Propriedade } from '../types';
import { formatBRL, calcularPatrimonio, calcularValorInflacionado } from '../utils';
import { useJogadorData } from '../hooks/useJogadorData';

const ROLETA_ALIQUOTAS = [0, 5, 10, 20, 25, 15, 1];
const propDataTyped = propriedadesData as Record<string, Propriedade>;

export default function PainelJogador() {
  const { salaId, jogadorId } = useParams();
  const navigate = useNavigate();
  
  const { salaDados, jogador, outrosJogadores, dividasAtivas, aquisicaoAlvo, lotesTesouro, meuTesouro, manchetes, leilao, transacoes } = useJogadorData(salaId, jogadorId);

  const [abaPrincipal, setAbaPrincipal] = useState<'CARTEIRA' | 'MEUS_ATIVOS' | 'FINANCAS'>('CARTEIRA');
  const [propriedadeSelecionadaKey, setPropriedadeSelecionadaKey] = useState<string | null>(null);
  const propriedadeSelecionadaData = propriedadeSelecionadaKey ? propDataTyped[propriedadeSelecionadaKey] : null;
  
  const [valorPix, setValorPix] = useState('');
  const [destinatarioId, setDestinatarioId] = useState('');
  const [isRequesting, setIsRequesting] = useState(false);
  const [modalObjetivos, setModalObjetivos] = useState(false);
  
  const [dividaDevedorId, setDividaDevedorId] = useState('');
  const [dividaValorTotal, setDividaValorTotal] = useState('');
  const [dividaParcelas, setDividaParcelas] = useState('2');
  
  const [valorBndes, setValorBndes] = useState('');
  const [valorInvestimento, setValorInvestimento] = useState('');
  const [isInvestindo, setIsInvestindo] = useState(false);
  const [tempoRestante, setTempoRestante] = useState<number>(0);
  const [loadingLance, setLoadingLance] = useState(false);
  const [transferirPara, setTransferirPara] = useState('');
  const [quemPagaTaxa, setQuemPagaTaxa] = useState<'VENDEDOR' | 'COMPRADOR'>('VENDEDOR');

  const patrimonioTotal = jogador ? calcularPatrimonio(jogador) : 0;

  const regrasPontosExpansao: Record<string, Record<number, number>> = {
    'Residencial': { 2: 2, 3: 3, 4: 4 },
    'Agronegócio': { 2: 3, 3: 5 },
    'Industrial': { 2: 2, 3: 3 },
    'Tecnologia': { 2: 1, 3: 2, 4: 3, 5: 5 }
  };

  const ehUltimaExpansao = (prop: Propriedade, nivelAtual: number) => {
    const limite = (prop.expansoes?.length || 0) + (prop.expansao_maxima ? 2 : 1);
    return (nivelAtual + 1) === limite;
  };

  // Calcula o custo da obra, converte o K/M e já aplica a inflação da sala
  const getCustoMelhoria = (prop: Propriedade, nivelAtual: number) => {
    const melhoriaStr = prop.melhoria;
    if (!melhoriaStr) return calcularValorInflacionado(prop.preco * 0.5, salaDados?.inflacaoAcumulada);
    
    const partes = melhoriaStr.split('/');
    const alvoStr = (partes.length > 1 && ehUltimaExpansao(prop, nivelAtual)) ? partes[1].trim() : partes[0].trim();
    
    let valorBaseNum = parseInt(alvoStr.replace(/\D/g, ''));
    if (alvoStr.toUpperCase().includes('K')) valorBaseNum *= 1000;
    if (alvoStr.toUpperCase().includes('M')) valorBaseNum *= 1000000;
    
    const custoOriginal = valorBaseNum || (prop.preco * 0.5);
    return calcularValorInflacionado(custoOriginal, salaDados?.inflacaoAcumulada);
  };

  // 4. Calcula o lucro atual para mostrar no modal
  const calcularLucroAtual = (prop: Propriedade, nivel: number) => {
    const indice = salaDados?.inflacaoAcumulada || 1.0;
    const base = prop.producao || prop.aluguel_base || prop.aluguel || 0;
    
    // Aplicamos a inflação no valor base antes de calcular o nível
    const baseInflacionada = calcularValorInflacionado(base, indice);

    if (nivel === 1) return formatBRL(baseInflacionada);
    
    const expansoes = prop.expansoes || [];
    if (nivel > 1 && nivel <= (expansoes.length + 1)) {
      return formatBRL(calcularValorInflacionado(expansoes[nivel - 2], indice));
    }
    
    if (prop.expansao_maxima) {
      return `${formatBRL(baseInflacionada)} x 🎲 (Dados)`;
    }
    
    return formatBRL(calcularValorInflacionado(expansoes[expansoes.length - 1] || base, indice));
  };

  useEffect(() => {
    if (!sessionStorage.getItem(`auth_${salaId}_${jogadorId}`)) {
      navigate(`/`);
    }
  }, [salaId, jogadorId, navigate]);

  useEffect(() => {
    let intervalo: any;
    if (leilao && leilao.encerraEm) {
      intervalo = setInterval(() => {
        const diff = Math.floor((new Date(leilao.encerraEm).getTime() - new Date().getTime()) / 1000);
        setTempoRestante(diff > 0 ? diff : 0);
      }, 1000);
    }
    return () => clearInterval(intervalo);
  }, [leilao]);

  const [tempoDefesa, setTempoDefesa] = useState(0);
  useEffect(() => {
    let int: any;
    if (aquisicaoAlvo) {
      int = setInterval(() => {
         const diff = Math.floor((new Date(aquisicaoAlvo.encerraEm).getTime() - Date.now()) / 1000);
         setTempoDefesa(diff > 0 ? diff : 0);
      }, 1000);
    }
    return () => clearInterval(int);
  }, [aquisicaoAlvo]);

  const realizarTransferencia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jogador) return;
    const valorNum = Number(valorPix);
    if (jogador.saldo < valorNum) return toast.error("Saldo insuficiente.");
    setIsRequesting(true);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'partidas', salaId!, 'jogadores', jogadorId!), { saldo: increment(-valorNum) });
      if (destinatarioId !== 'Banco') batch.update(doc(db, 'partidas', salaId!, 'jogadores', destinatarioId), { saldo: increment(valorNum) });
      await batch.commit();
      await addDoc(collection(db, 'partidas', salaId!, 'transacoes'), { descricao: `PIX para ${destinatarioId === 'Banco' ? 'O Estado' : outrosJogadores.find(j=>j.id===destinatarioId)?.nome}`, valor: valorNum, envolvidos: [jogadorId, destinatarioId], criadaEm: new Date().toISOString() });
      toast.success("Pix enviado!"); setValorPix(''); setDestinatarioId('');
    } catch (e) { toast.error("Falha no Pix."); } finally { setIsRequesting(false); }
  };

  const gerirFundo = async (tipo: 'APLICAR' | 'RESGATAR', e: React.FormEvent) => {
    e.preventDefault();
    if (!salaId || !jogador || !jogadorId || !valorInvestimento) return;
    const valorNum = Number(valorInvestimento);
    if (valorNum <= 0) return toast.error("Digite um valor válido.");
    if (tipo === 'APLICAR' && jogador.saldo < valorNum) return toast.error("Saldo insuficiente.");
    if (tipo === 'RESGATAR' && (salaDados?.poupancaTrancada || (jogador.poupanca || 0) < valorNum)) return toast.error("Bloqueado ou sem saldo.");
    setIsInvestindo(true);
    try {
      const jogRef = doc(db, 'partidas', salaId, 'jogadores', jogadorId);
      if (tipo === 'APLICAR') {
        await updateDoc(jogRef, { saldo: increment(-valorNum), poupanca: increment(valorNum) });
        await addDoc(collection(db, 'partidas', salaId, 'transacoes'), { descricao: `Aplicação no Fundo DI`, valor: valorNum, envolvidos: [jogadorId], criadaEm: new Date().toISOString() });
      } else {
        await updateDoc(jogRef, { saldo: increment(valorNum), poupanca: increment(-valorNum) });
        await addDoc(collection(db, 'partidas', salaId, 'transacoes'), { descricao: `Resgate do Fundo DI`, valor: valorNum, envolvidos: [jogadorId], criadaEm: new Date().toISOString() });
      }
      toast.success(tipo === 'APLICAR' ? "Aplicado no Fundo DI." : "Resgate Concluído.");
      setValorInvestimento('');
    } catch (error) { toast.error("Erro ao investir."); } finally { setIsInvestindo(false); }
  };

  const usarRoleta = async (acao: 'IR' | 'FIANCA' | 'AUXILIO') => {
    if (!salaId || !jogador || !jogadorId) return;
    const idx = salaDados?.aliquotaIndex || 0;
    const taxa = ROLETA_ALIQUOTAS[idx];
    const valor = Math.floor(jogador.saldo * (taxa / 100));
    
    if (!window.confirm(`A alíquota atual é de ${taxa}%. O valor será de R$ ${formatBRL(valor)}. Enviar requerimento ao Estado?`)) return;

    setIsRequesting(true);
    try {
      await addDoc(collection(db, 'partidas', salaId, 'solicitacoes_estado'), {
        jogadorId, jogadorNome: jogador.nome, tipo: acao, taxa, valor, status: 'PENDENTE', criadaEm: new Date().toISOString()
      });
      toast.success(`Requerimento enviado ao Estado!`);
    } catch (error) { toast.error("Erro na roleta."); } finally { setIsRequesting(false); }
  };

  const emitirTituloDivida = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!salaId || !jogador || !jogadorId || !dividaDevedorId || !dividaValorTotal) return;
    const valTotal = Number(dividaValorTotal); const parc = Number(dividaParcelas);
    if (valTotal <= 0 || parc < 1 || parc > 12) return toast.error("Valores inválidos.");
    setIsRequesting(true);
    try {
      const valorParcela = Math.floor(valTotal / parc);
      await addDoc(collection(db, 'partidas', salaId, 'dividas'), {
        credorId: jogadorId, credorNome: jogador.nome, devedorId: dividaDevedorId, devedorNome: outrosJogadores.find(j => j.id === dividaDevedorId)?.nome,
        valorTotal: valTotal, parcelasTotal: parc, parcelasPagas: 0, valorParcela: valorParcela, status: 'ATIVA', criadaEm: new Date().toISOString()
      });
      toast.success(`Título emitido para cobrança!`);
      setDividaDevedorId(''); setDividaValorTotal(''); setDividaParcelas('2');
    } catch (error) { toast.error("Erro."); } finally { setIsRequesting(false); }
  };

  const solicitarBNDES = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jogador) return;
    const v = Number(valorBndes);
    const limite = patrimonioTotal * 0.3;
    if (v > limite) return toast.error(`Seu limite de crédito é R$ ${limite.toLocaleString('pt-BR')}`);
    
    const temBndes = dividasAtivas.some(d => d.tipo === 'BNDES' && d.devedorId === jogadorId);
    if (temBndes) return toast.error("Você já possui um contrato BNDES ativo. Quite-o primeiro.");

    const parcelas = Math.max(1, Math.ceil(v / 175000));
    const aliquotaAtual = ROLETA_ALIQUOTAS[salaDados?.aliquotaIndex || 0];
    const jurosTotal = aliquotaAtual + (parcelas * 2);
    const valorComJuros = v * (1 + (jurosTotal / 100));
    const valorParcela = Math.floor(valorComJuros / parcelas);

    if (!window.confirm(`Empréstimo de R$ ${v.toLocaleString()}.\nJuros: ${jurosTotal}% (Roleta: ${aliquotaAtual}% + Prazo: ${parcelas * 2}%).\nParcela: ${parcelas}x de R$ ${valorParcela.toLocaleString()} descontadas do salário.\nEnviar proposta?`)) return;

    setIsRequesting(true);
    try {
      await addDoc(collection(db, 'partidas', salaId!, 'solicitacoes_estado'), {
        jogadorId, jogadorNome: jogador.nome, tipo: 'BNDES', valorSolicitado: v, valorTotal: valorComJuros,
        parcelas, jurosTotal, valorParcela, status: 'PENDENTE', criadaEm: new Date().toISOString()
      });
      toast.success("Proposta enviada ao Banco Central.");
      setValorBndes('');
    } catch (e) { toast.error("Erro ao solicitar."); } finally { setIsRequesting(false); }
  };

  const solicitarLucroLicitacao = async () => {
    if (!jogador || !jogador.licitacoes || jogador.licitacoes.length === 0) return toast.error("Sem propriedades em licitação.");
    
    let lucroBaseTotal = 0;
    jogador.licitacoes.forEach((propKey: string) => {
       const prop = propDataTyped[propKey];
       if (prop) lucroBaseTotal += (prop.producao || prop.aluguel_base || prop.aluguel || 0);
    });

    if (lucroBaseTotal <= 0) return;

    const valorFinal = calcularValorInflacionado(lucroBaseTotal, salaDados?.inflacaoAcumulada);

    if (!window.confirm(`Rendimento Atualizado (Com Inflação): R$ ${formatBRL(valorFinal)}\n\nConfirmar solicitação ao Estado?`)) return;

    setIsRequesting(true);
    try {
      await addDoc(collection(db, 'partidas', salaId!, 'solicitacoes_estado'), {
        jogadorId, jogadorNome: jogador.nome, tipo: 'LUCRO_LICITACAO', valor: valorFinal, status: 'PENDENTE', criadaEm: new Date().toISOString()
      });
      toast.success(`Rendimento solicitado com sucesso!`);
    } catch (e) { toast.error("Erro."); } finally { setIsRequesting(false); }
  };

  const solicitarProLabore = async () => {
    if (!jogador) return;
    setIsRequesting(true);
    try {
      // 1. SALÁRIO FIXO + CÁLCULO DE PONTOS
      const salarioBaseFixo = 200000;
      const imoveisComuns = (jogador.inventario || []).filter(key => propDataTyped[key]?.tipo !== 'Multinacional');
      const pontosExpansaoGerados = imoveisComuns.length;

      // 2. CÁLCULO DA PRODUÇÃO TOTAL (Soma de todos os ativos)
      let lucroTotalAtivos = 0;
      let avisoDados = false;

      (jogador.inventario || []).forEach(propKey => {
        const prop = propDataTyped[propKey];
        if (!prop) return;

        const nivel = (jogador.niveisPropriedade && jogador.niveisPropriedade[propKey]) || 1;
        const prodBase = prop.producao || prop.aluguel_base || prop.aluguel || 0;

        if (nivel === 1) {
          lucroTotalAtivos += prodBase;
        } else {
          const expansoes = prop.expansoes || [];
          const maxNivelSemDados = expansoes.length + 1;

          if (nivel <= maxNivelSemDados) {
            // Níveis intermediários vêm do array 'expansoes'
            lucroTotalAtivos += (expansoes[nivel - 2] || prodBase);
          } else if (prop.expansao_maxima) {
            // Se estiver no nível máximo com regra de dados, somamos a base 
            // e avisamos que o Banco deve rodar o bónus manual
            lucroTotalAtivos += prodBase; 
            avisoDados = true;
          }
        }
      });

      // 3. DEDUÇÕES E RENDIMENTOS (Tesouro e BNDES)
      let deducoesEstado = 0;
      const dividasParaPagar: any[] = [];
      
      // Captura tanto BNDES quanto IGF (que têm credor 'BANCO' ou tipos específicos)
      const dividasFederais = dividasAtivas.filter(d => (d.tipo === 'BNDES' || d.tipo === 'IGF') && d.devedorId === jogadorId);
      
      dividasFederais.forEach(divida => {
        deducoesEstado += divida.valorParcela;
        dividasParaPagar.push(divida);
      });

      let rendimentoTesouro = 0;
      let devolucaoPrincipal = 0;
      const lotesVencidosIds: string[] = []; 
      const lotesAtivosIds: string[] = [];

      meuTesouro.forEach(t => {
        const turnos = Number(t.turnosRestantes);
        if (turnos > 0) {
          rendimentoTesouro += t.tipoRendimento === 'PREFIXADO' ? Number(t.rendimentoTurno) : 
            Math.floor(Number(t.valorInvestido) * ((ROLETA_ALIQUOTAS[salaDados?.aliquotaIndex || 0] * 2) / 100) / Number(t.duracaoTurnos));
        }
        if (turnos <= 1) {
          devolucaoPrincipal += Number(t.valorInvestido);
          lotesVencidosIds.push(t.id);
        } else {
          lotesAtivosIds.push(t.id);
        }
      });

      const valorFinal = salarioBaseFixo + lucroTotalAtivos + rendimentoTesouro + devolucaoPrincipal - deducoesEstado;

      // 4. ENVIO DA SOLICITAÇÃO
      await addDoc(collection(db, 'partidas', salaId!, 'salarios'), {
        jogadorId, 
        jogadorNome: jogador.nome, 
        valorBase: salarioBaseFixo + lucroTotalAtivos, 
        valorLiquido: valorFinal,
        deducoesEstado,
        dividasPagas: dividasParaPagar,
        pontosExpansaoGerados,
        lotesVencidosIds,
        lotesAtivosIds,
        licitacoes: jogador.licitacoes || [],
        mensagemEspecial: avisoDados ? "⚠️ Requer Rolagem de Dados (Nível Máximo)" : "",
        status: 'PENDENTE', 
        criadaEm: new Date().toISOString()
      });

      toast.success(`Pró-Labore solicitado! Lucro de Ativos: R$ ${formatBRL(lucroTotalAtivos)}`);
    } catch (e) { toast.error("Erro no Pró-Labore"); } finally { setIsRequesting(false); }
  };

  const executarExpansao = async (propKey: string) => {
    if (!jogador || !jogadorId || !salaId) return;
    
    const propInfo = propDataTyped[propKey];
    const nivelAtual = (jogador.niveisPropriedade && jogador.niveisPropriedade[propKey]) || 1;
    const proxNivel = nivelAtual + 1;
    
    const regraTipo = regrasPontosExpansao[propInfo.tipo] || {};
    const custoPontos = regraTipo[proxNivel];

    if (!custoPontos) return toast.error("Ativo já está no potencial máximo!");

    const custoDinheiro = getCustoMelhoria(propInfo, nivelAtual);

    if ((jogador.pontosExpansao || 0) < custoPontos) return toast.error(`Faltam ${custoPontos - (jogador.pontosExpansao || 0)} Pontos de Expansão.`);
    if (jogador.saldo < custoDinheiro) return toast.error("Saldo em conta insuficiente para a obra.");

    if (!window.confirm(`Confirmar Expansão para Nível ${proxNivel}?\nCusto: ${custoPontos} Pts + R$ ${formatBRL(custoDinheiro)}`)) return;

    setIsRequesting(true);
    try {
      const novosNiveis = { ...(jogador.niveisPropriedade || {}), [propKey]: proxNivel };
      const batch = writeBatch(db);
      
      batch.update(doc(db, 'partidas', salaId, 'jogadores', jogadorId), { 
        saldo: increment(-custoDinheiro),
        pontosExpansao: increment(-custoPontos),
        niveisPropriedade: novosNiveis
      });

      await batch.commit();
      await addDoc(collection(db, 'partidas', salaId, 'transacoes'), { 
        descricao: `EXPANSÃO: ${propInfo.nome} elevada ao Nível ${proxNivel}`, 
        valor: custoDinheiro, envolvidos: [jogadorId], criadaEm: new Date().toISOString() 
      });

      toast.success("Expansão concluída!");
    } catch (e) { toast.error("Erro na expansão."); } finally { setIsRequesting(false); }
  };

  const comprarTesouro = async (lote: any) => {
    if (!jogador) return;
    const v = Number(lote.valorInvestido); 
    if (jogador.saldo < v) return toast.error(`Você não tem R$ ${formatBRL(v)} livre em caixa.`);
    if (lote.quantidadeDisponivel !== undefined && lote.quantidadeDisponivel <= 0) return toast.error("Este lote esgotou!");
    if (!window.confirm(`Travar R$ ${formatBRL(v)} pelas próximas ${lote.duracaoTurnos} passagens pelo Início?`)) return;

    setIsRequesting(true);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'partidas', salaId!, 'jogadores', jogadorId!), { saldo: increment(-v) });
      
      const rendimentoTurno = lote.tipoRendimento === 'PREFIXADO' ? Math.floor(v * (Number(lote.rendimentoFixo) / 100) / Number(lote.duracaoTurnos)) : 0;
      
      const novoTesouroRef = doc(collection(db, 'partidas', salaId!, 'tesouro'));
      batch.set(novoTesouroRef, {
        ...lote, 
        donoId: jogadorId, 
        ativo: false, 
        turnosRestantes: Number(lote.duracaoTurnos), 
        rendimentoTurno: rendimentoTurno, 
        resgatado: false
      });

      if (lote.quantidadeDisponivel !== undefined) {
         const loteGlobalRef = doc(db, 'partidas', salaId!, 'tesouro', lote.id);
         const novaQuantidade = lote.quantidadeDisponivel - 1;
         batch.update(loteGlobalRef, { 
             quantidadeDisponivel: increment(-1),
             ativo: novaQuantidade > 0
         });
      }

      await batch.commit();
      toast.success("Títulos Adquiridos!");
    } catch (e) { toast.error("Erro."); } finally { setIsRequesting(false); }
  };

  const resgatarTesouroAntecipado = async (t: any) => {
      const investido = Number(t.valorInvestido);
      
      const desagioAtual = ROLETA_ALIQUOTAS[salaDados?.aliquotaIndex || 0];
      const valorResgate = Math.floor(investido * (1 - desagioAtual / 100));

      if (!window.confirm(`ATENÇÃO: Resgatar o título "${t.nome}" antes do prazo anula juros futuros e aplica a taxa atual da roleta como multa (${desagioAtual}%).\n\nVocê receberá R$ ${formatBRL(valorResgate)} dos R$ ${formatBRL(investido)} originais.\n\nDeseja quebrar o contrato?`)) return;

      setIsRequesting(true);
      try {
          const batch = writeBatch(db);
          batch.update(doc(db, 'partidas', salaId!, 'jogadores', jogadorId!), { saldo: increment(valorResgate) });
          batch.update(doc(db, 'partidas', salaId!, 'tesouro', t.id), { resgatado: true, turnosRestantes: 0 });
          await batch.commit();
          await addDoc(collection(db, 'partidas', salaId!, 'transacoes'), { descricao: `Quebra de Contrato: ${t.nome} (-${desagioAtual}%)`, valor: valorResgate, envolvidos: [jogadorId], criadaEm: new Date().toISOString() });
          toast.success(`Resgate concluído (Multa de ${desagioAtual}% aplicada).`);
      } catch (e) { toast.error("Erro ao resgatar."); } finally { setIsRequesting(false); }
  };

  const iniciarAquisicaoHostil = async (propKey: string, donoId: string) => {
    if (!jogador) return;
    if (jogador.preso) return toast.error("Você está preso! Pague a fiança primeiro.");

    const propInfo = propDataTyped[propKey];
    // Pega o número de tentativas anteriores para essa propriedade específica
    const tentativas = jogador.tentativasAquisicao?.[propKey] || 0;

    // 1. Verificação de Banimento Permanente
    if (tentativas >= 3) {
      return toast.error("Você foi banido permanentemente das negociações desta propriedade.");
    }

    // 2. Verificação de Tempo de Espera (Cooldown)
    const bloqueioAte = jogador.bloqueiosAquisicao?.[propKey];
    if (bloqueioAte && new Date() < new Date(bloqueioAte)) {
      const diff = Math.ceil((new Date(bloqueioAte).getTime() - Date.now()) / 60000);
      return toast.error(`Aguarde ${diff} min para tentar novamente esta propriedade.`);
    }

    // 3. Cálculo Progressivo (3x -> 4x -> 5x)
    const multiplicador = 3 + tentativas;
    const precoReal = calcularValorInflacionado(propInfo.preco, salaDados?.inflacaoAcumulada);
    const valorAtaque = precoReal * multiplicador;
    
    // Multa de Defesa baseada na roleta (Volátil)
    const taxaRoleta = ROLETA_ALIQUOTAS[salaDados?.aliquotaIndex || 0];
    const taxaDefesa = Math.floor(precoReal * (taxaRoleta / 100));

    if (jogador.saldo < valorAtaque) return toast.error(`Saldo insuficiente (R$ ${formatBRL(valorAtaque)}).`);

    if (!window.confirm(`TENTATIVA #${tentativas + 1}: Ofertar R$ ${formatBRL(valorAtaque)} (${multiplicador}x)?\nSua identidade será oculta.`)) return;

    setIsRequesting(true);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'partidas', salaId!, 'jogadores', jogadorId!), { saldo: increment(-valorAtaque) });
      
      const aqRef = doc(collection(db, 'partidas', salaId!, 'aquisicoes'));
      batch.set(aqRef, {
        propriedadeKey: propKey, 
        atacanteId: jogadorId, 
        atacanteNome: "Investidor Anônimo",
        defensorId: donoId, 
        defensorNome: outrosJogadores.find(j=>j.id===donoId)?.nome,
        valorBloqueado: valorAtaque, 
        taxaDefesa: taxaDefesa, 
        tentativaNumero: tentativas + 1,
        status: 'PENDENTE', 
        encerraEm: new Date(Date.now() + 60000).toISOString()
      });
      await batch.commit();
      toast.success("Ataque Anônimo lançado!");
      setPropriedadeSelecionadaKey(null);
    } catch (e) { toast.error("Erro."); } finally { setIsRequesting(false); }
  };

  const defenderAquisicao = async () => {
    if (!aquisicaoAlvo || !jogador) return;
    if (jogador.saldo < aquisicaoAlvo.taxaDefesa) return toast.error("Liquidez insuficiente para a Defesa.");
    
    setIsRequesting(true);
    try {
      const batch = writeBatch(db);
      // 1. Cobra a multa (volátil) do defensor
      batch.update(doc(db, 'partidas', salaId!, 'jogadores', jogadorId!), { saldo: increment(-aquisicaoAlvo.taxaDefesa) });
      
      // 2. Devolve o dinheiro do ataque para o atacante
      batch.update(doc(db, 'partidas', salaId!, 'jogadores', aquisicaoAlvo.atacanteId), { saldo: increment(aquisicaoAlvo.valorBloqueado) });

      // 3. Aplica Punidores ao Atacante (Tempo de espera ou Prisão)
      const n = aquisicaoAlvo.tentativaNumero;
      let tempoMinutos = 0;
      let vaiPreso = false;

      if (n === 1) tempoMinutos = 5;
      else if (n === 2) tempoMinutos = 10;
      else if (n === 3) vaiPreso = true;

      const atacanteRef = doc(db, 'partidas', salaId!, 'jogadores', aquisicaoAlvo.atacanteId);
      const dataUpdate: any = {
        [`tentativasAquisicao.${aquisicaoAlvo.propriedadeKey}`]: increment(1)
      };

      if (vaiPreso) {
        dataUpdate.preso = true;
      } else {
        dataUpdate[`bloqueiosAquisicao.${aquisicaoAlvo.propriedadeKey}`] = new Date(Date.now() + tempoMinutos * 60000).toISOString();
      }

      batch.update(atacanteRef, dataUpdate);
      batch.update(doc(db, 'partidas', salaId!, 'aquisicoes', aquisicaoAlvo.id), { status: 'DEFENDIDA' });

      await batch.commit();
      toast.success(vaiPreso ? "O Atacante foi identificado e preso!" : "Defesa concluída! O Atacante está bloqueado.");
    } catch (e) { toast.error("Erro na defesa."); } finally { setIsRequesting(false); }
  };

  const solicitarTransferenciaImovel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferirPara || !propriedadeSelecionadaKey || !jogador) return;
    setIsRequesting(true);
    try {
      await addDoc(collection(db, 'partidas', salaId!, 'transferencias'), {
        propriedadeKey: propriedadeSelecionadaKey, vendedorId: jogadorId, vendedorNome: jogador.nome,
        compradorId: transferirPara, compradorNome: outrosJogadores.find(j => j.id === transferirPara)?.nome,
        quemPagaTaxa: quemPagaTaxa, status: 'PENDENTE', criadaEm: new Date().toISOString()
      });
      toast.success("Contrato enviado ao Estado.");
      setPropriedadeSelecionadaKey(null); setTransferirPara('');
    } catch (error) { toast.error("Erro."); } finally { setIsRequesting(false); }
  };

  const colocarEmLicitacao = async (propKey: string) => {
    if (!window.confirm("Essa propriedade será repassada ao Governo. Continuar?")) return;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'partidas', salaId!, 'jogadores', jogadorId!), { inventario: arrayRemove(propKey), licitacoes: arrayUnion(propKey) });
      await batch.commit();
      toast.success("Enviado para Licitação.");
      setPropriedadeSelecionadaKey(null);
    } catch (error) { toast.error("Erro."); }
  };

  const darLance = async (incremento: number) => {
    if (!jogador) return;
    const novoValor = leilao.lanceAtual + incremento;
    if (jogador.saldo < novoValor) return toast.error("Saldo insuficiente!");
    setLoadingLance(true);
    try {
      const leilaoRef = doc(db, 'partidas', salaId!, 'leilao', 'atual');
      const novoHistorico = [{ nome: jogador.nome, valor: novoValor }, ...(leilao.historico || [])].slice(0, 3);
      let novoEncerraEm = leilao.encerraEm;
      if (tempoRestante < 15) novoEncerraEm = new Date(Date.now() + 15000).toISOString();
      await updateDoc(leilaoRef, { lanceAtual: novoValor, maiorLicitanteId: jogadorId, maiorLicitanteNome: jogador.nome, historico: novoHistorico, encerraEm: novoEncerraEm });
    } catch (error) { toast.error("Erro."); } finally { setLoadingLance(false); }
  };

  const pagarParcela = async (divida: any) => {
    if (!jogador) return;
    if (jogador.saldo < divida.valorParcela) return toast.error("Saldo insuficiente.");
    setIsRequesting(true);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'partidas', salaId!, 'jogadores', jogadorId!), { saldo: increment(-divida.valorParcela) });
      batch.update(doc(db, 'partidas', salaId!, 'jogadores', divida.credorId), { saldo: increment(divida.valorParcela) });
      const novasPagas = divida.parcelasPagas + 1;
      batch.update(doc(db, 'partidas', salaId!, 'dividas', divida.id), { parcelasPagas: novasPagas, status: novasPagas >= divida.parcelasTotal ? 'QUITADA' : 'ATIVA' });
      await batch.commit();
      toast.success("Parcela paga!");
    } catch (error) { toast.error("Erro."); } finally { setIsRequesting(false); }
  };

  const toggleTarefa = async (index: number) => {
    if (!jogador) return;
    const novasTarefas = [...(jogador.tarefasConcluidas || [false, false, false, false])];
    novasTarefas[index] = !novasTarefas[index];
    await updateDoc(doc(db, 'partidas', salaId!, 'jogadores', jogadorId!), { tarefasConcluidas: novasTarefas });
  };

  const declararVitoria = async () => {
    if (!window.confirm("Tem certeza? O Estado fará uma auditoria na sua conta. Se for blefe, você pode ser punido!")) return;
    setIsRequesting(true);
    try {
      await updateDoc(doc(db, 'partidas', salaId!, 'jogadores', jogadorId!), { declarouVitoria: true });
      toast.success("Vitória Declarada! Aguardando o Estado.");
      setModalObjetivos(false);
    } catch (e) { toast.error("Erro ao declarar vitória."); } finally { setIsRequesting(false); }
  };

  const logout = () => { sessionStorage.removeItem(`auth_${salaId}_${jogadorId}`); navigate('/'); };

  if (!jogador || !salaDados) return <div className="text-center p-10 font-bold uppercase text-slate-600">Acessando Conta...</div>;

  if (salaDados.status === 'AGUARDANDO') {
    return (
      <div className="max-w-2xl mx-auto min-h-screen flex flex-col justify-center items-center p-6 text-center space-y-8 bg-slate-950">
        <div className="w-24 h-24 rounded-3xl flex items-center justify-center font-black text-4xl border border-slate-700 bg-slate-900 shadow-2xl" style={{ color: jogador.cor, borderColor: jogador.cor }}>{jogador.nome[0].toUpperCase()}</div>
        <div>
          <h1 className="text-2xl font-black text-white uppercase tracking-tight mb-2">Fila de Abertura de Conta</h1>
          <p className="text-slate-400 font-bold uppercase tracking-widest text-xs leading-relaxed">Olá {jogador.nome}, aguarde o Estado autorizar o início do mercado financeiro.</p>
        </div>
        <div className="w-full bg-slate-900 rounded-3xl border border-slate-800 p-6 flex items-center justify-center gap-4">
          <div className="w-4 h-4 rounded-full bg-emerald-500 animate-ping"></div>
          <span className="text-xs font-bold text-slate-300 uppercase tracking-widest">Conexão Estabelecida</span>
        </div>
      </div>
    );
  }

  if (salaDados.status === 'FINALIZADA') {
    return (
      <div className="max-w-md mx-auto min-h-screen flex flex-col justify-center items-center p-6 text-center space-y-8 bg-slate-950">
        <div className="w-24 h-24 bg-slate-900 border border-slate-700 rounded-3xl flex items-center justify-center text-4xl shadow-2xl">🏆</div>
        <div>
          <h1 className="text-2xl font-black text-white uppercase tracking-tight mb-2">Mercado Encerrado</h1>
          <p className="text-slate-400 font-bold uppercase tracking-widest text-xs leading-relaxed">O Estado finalizou as operações financeiras desta sessão.</p>
        </div>
        <div className="w-full bg-slate-900 rounded-3xl border border-slate-800 p-6 shadow-xl">
          <p className="text-[10px] text-emerald-400 font-bold uppercase tracking-widest mb-1">Seu Patrimônio Líquido Final</p>
          <h2 className="text-3xl font-mono font-black text-white">R$ {formatBRL(patrimonioTotal)}</h2>
          <div className="mt-4 flex flex-col gap-1 text-[10px] text-slate-400 uppercase tracking-widest">
            <p>Saldo em Conta: R$ {formatBRL(jogador.saldo)}</p>
            <p>Fundo DI: R$ {formatBRL(jogador.poupanca || 0)}</p>
            <p>Ativos Físicos: {(jogador.inventario||[]).length + (jogador.licitacoes||[]).length}</p>
          </div>
        </div>
        <button onClick={() => navigate('/')} className="w-full py-5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-black text-xs uppercase tracking-[0.2em] rounded-2xl transition-all">Sair do App</button>
      </div>
    );
  }

  const propSelecionada = propriedadeSelecionadaKey ? propDataTyped[propriedadeSelecionadaKey] : null;
  const isDono = (jogador.inventario || []).includes(propriedadeSelecionadaKey || '');
  
  const nivelMaximo = propSelecionada ? ((propSelecionada.expansoes?.length || 0) + (propSelecionada.expansao_maxima ? 2 : 1)) : 3;

  return (
    <div className="bg-slate-950 min-h-screen text-white pb-10">
      <div className="max-w-md mx-auto space-y-4 pt-4 px-4 relative">
        
        {/* ALERTA CRÍTICO: SENDO ALVO DE AQUISIÇÃO HOSTIL */}
        {aquisicaoAlvo && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-rose-950/95 backdrop-blur-md">
            <div className="bg-slate-900 border-4 border-rose-600 rounded-3xl p-6 w-full max-w-sm text-center shadow-[0_0_50px_rgba(225,29,72,0.6)] animate-in zoom-in">
               <div className="w-16 h-16 bg-rose-600 rounded-full flex items-center justify-center text-3xl mx-auto mb-4 animate-bounce">⚠️</div>
               <h2 className="text-2xl font-black text-white uppercase tracking-tight mb-2">AQUISIÇÃO HOSTIL DETECTADA</h2>
               <p className="text-sm font-bold text-rose-400 uppercase tracking-widest mb-6">A corporação de <span className="text-white">{aquisicaoAlvo.atacanteNome}</span> está tentando tomar <span className="text-white">{propDataTyped[aquisicaoAlvo.propriedadeKey]?.nome}</span>.</p>
               <div className="bg-slate-950 p-4 rounded-xl border border-rose-900/50 mb-6">
                  <p className="text-[10px] text-slate-400 uppercase tracking-widest mb-2">Pague a taxa judicial para bloquear a fusão</p>
                  <p className="text-2xl font-mono font-black text-rose-500">R$ {formatBRL(aquisicaoAlvo.taxaDefesa)}</p>
                  <p className="text-[10px] text-slate-500 mt-2">Você tem {tempoDefesa} segundos para bloquear.</p>
               </div>
               <button disabled={isRequesting} onClick={defenderAquisicao} className="w-full py-4 bg-rose-600 text-white font-black text-sm uppercase tracking-widest rounded-xl hover:bg-rose-500 transition-all shadow-lg">Pagar e Bloquear Fusão</button>
               <p className="text-[9px] text-slate-500 mt-4 uppercase">Se o tempo acabar, a propriedade será transferida e você receberá R$ {formatBRL(aquisicaoAlvo.valorBloqueado)}.</p>
            </div>
          </div>
        )}

        {/* OVERLAY DE PREGÃO ELETRÔNICO */}
        {leilao && (
          <div className="bg-indigo-950/90 border-2 border-indigo-500/50 rounded-3xl p-5 shadow-[0_0_30px_rgba(79,70,229,0.4)] animate-in slide-in-from-top-4 mb-6 relative overflow-hidden">
            <div className="absolute top-0 inset-x-0 h-2 bg-linear-to-r from-indigo-500 to-purple-500 animate-pulse"></div>
            <div className="flex justify-between items-center mb-4 mt-1">
              <h2 className="text-xs font-black text-indigo-400 uppercase tracking-widest flex items-center gap-2"><span className="text-lg">⚖️</span> Pregão Ao Vivo</h2>
              <div className={`px-3 py-1 rounded text-xs font-black font-mono flex items-center gap-2 ${tempoRestante < 10 ? 'bg-red-600 text-white animate-pulse' : 'bg-indigo-900 text-indigo-200'}`}>
                ⏱️ {Math.floor(tempoRestante / 60)}:{(tempoRestante % 60).toString().padStart(2, '0')}
              </div>
            </div>
            <div className="text-center mb-6">
              <p className="text-[10px] text-slate-400 uppercase tracking-widest mb-1">Em disputa</p>
              <h3 className="text-2xl font-black text-white uppercase tracking-tight">{propDataTyped[leilao.propriedadeKey]?.nome}</h3>
              <div className="mt-4 bg-slate-900/80 p-4 rounded-xl border border-indigo-900/50">
                <p className="text-[10px] text-indigo-400 uppercase tracking-widest mb-1 font-bold">LANCE ATUAL</p>
                <h1 className="text-4xl font-mono font-black text-indigo-400">R$ {formatBRL(leilao.lanceAtual)}</h1>
                {leilao.maiorLicitanteId === jogadorId && <p className="text-xs text-emerald-400 font-bold uppercase mt-2">Você está ganhando!</p>}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 mb-4">
              <button disabled={loadingLance || leilao.maiorLicitanteId === jogadorId} onClick={() => darLance(1000)} className="bg-indigo-600 hover:bg-indigo-500 text-white py-3 rounded-xl font-black text-[11px] disabled:opacity-50">+ 1k</button>
              <button disabled={loadingLance || leilao.maiorLicitanteId === jogadorId} onClick={() => darLance(5000)} className="bg-indigo-600 hover:bg-indigo-500 text-white py-3 rounded-xl font-black text-[11px] disabled:opacity-50">+ 5k</button>
              <button disabled={loadingLance || leilao.maiorLicitanteId === jogadorId} onClick={() => darLance(10000)} className="bg-indigo-600 hover:bg-indigo-500 text-white py-3 rounded-xl font-black text-[11px] disabled:opacity-50">+ 10k</button>
            </div>
            <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
              <p className="text-[9px] font-bold text-slate-500 uppercase mb-2 text-center">Últimos Lances (Anônimos)</p>
              {leilao.historico?.slice(0, 3).map((h: any, i: number) => (
                <div key={i} className="flex justify-between text-[11px] border-b border-slate-900 pb-1 mb-1"><span className="text-slate-400 italic">Investidor Oculto</span><span className="text-indigo-400 font-mono font-bold">R$ {formatBRL(h.valor)}</span></div>
              ))}
            </div>
          </div>
        )}

        {/* HEADER PATRIMONIAL */}
        <header className={`relative text-white p-6 rounded-[2.5rem] shadow-2xl overflow-hidden border border-slate-700 bg-slate-900 ${leilao ? 'opacity-50 pointer-events-none' : ''}`}>
          <div className="absolute top-0 inset-x-0 h-1" style={{ backgroundColor: jogador.cor }}></div>
          {jogador.preso && (
            <div className="bg-red-600 text-white p-4 rounded-2xl text-center font-black uppercase text-xs mb-4 animate-pulse">
              🚨 VOCÊ ESTÁ PRESO! Ações bloqueadas. Pague a fiança.
            </div>
          )}
          <div className="flex justify-between items-start mb-6">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center font-black text-lg border border-slate-700 bg-slate-950" style={{ color: jogador.cor }}>{jogador.nome[0].toUpperCase()}</div>
              <div><p className="font-bold text-sm tracking-tight text-slate-200">{jogador.nome}</p><p className="text-[9px] font-mono text-slate-500 uppercase tracking-widest">Conta Corrente</p></div>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setModalObjetivos(true)} className="p-2 bg-emerald-950 hover:bg-emerald-900 border border-emerald-900/50 rounded-xl text-xs transition-colors text-emerald-500">🏆 Meta</button>
              <button onClick={logout} className="p-2 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs">🔒 Sair</button>
            </div>
          </div>
          
          <div className="mb-4">
            <h2 className="text-3xl sm:text-4xl font-black font-mono tracking-tighter text-emerald-400 truncate"><span className="text-sm opacity-50 mr-1">R$</span>{formatBRL(jogador.saldo)}</h2>
            {/* Badge de Inflação no Cabeçalho */}
            <div className={`mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[9px] font-black uppercase tracking-widest ${
              (salaDados?.inflacaoAcumulada || 1) >= 1 
                ? 'bg-rose-950/30 text-rose-500 border-rose-900/30' 
                : 'bg-emerald-950/30 text-emerald-500 border-emerald-900/30'
            }`}>
              <span>{(salaDados?.inflacaoAcumulada || 1) >= 1 ? '📈' : '📉'}</span>
              <span>
                {(salaDados?.inflacaoAcumulada || 1) >= 1 ? 'Inflação' : 'Deflação'}: 
                {(((salaDados?.inflacaoAcumulada || 1) - 1) * 100).toFixed(1)}%
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 border-t border-slate-800 pt-4">
            <div><p className="text-[7px] font-bold uppercase text-slate-500 tracking-widest mb-1">Patrimônio</p><h1 className="text-[10px] font-black font-mono text-white truncate">R$ {formatBRL(patrimonioTotal)}</h1></div>
            <div className="border-l border-slate-700 pl-2"><p className="text-[7px] font-bold uppercase text-slate-500 tracking-widest mb-1">Investido</p><h1 className="text-[10px] font-black font-mono text-blue-400 truncate">R$ {formatBRL(jogador.poupanca || 0)}</h1></div>
            <div className="border-l border-slate-700 pl-2"><p className="text-[7px] font-bold uppercase text-amber-500 tracking-widest mb-1">Ptos Expansão</p><h1 className="text-[10px] font-black font-mono text-amber-400">{jogador.pontosExpansao || 0} ✨</h1></div>
          </div>
        </header>

        {/* BANNER DE MANCHETES */}
        {!leilao && manchetes.length > 0 && (
          <div className="bg-amber-950/40 border border-amber-900/50 rounded-2xl p-4 flex gap-3 items-start shadow-lg animate-in fade-in slide-in-from-top-4 mt-4">
            <div className="text-2xl pt-1">📰</div>
            <div className="flex-1">
              <p className="text-[9px] font-black text-amber-500 uppercase tracking-[0.2em] mb-1 flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span> Alerta de Mercado</p>
              <h4 className="text-sm font-bold text-white uppercase leading-tight mb-1">{manchetes[0].titulo}</h4>
              <p className="text-xs text-amber-200/80 leading-relaxed mb-2">{manchetes[0].texto}</p>
              <div className="bg-black/30 p-2 rounded-lg border border-amber-900/30"><p className="text-[10px] font-mono text-amber-400 uppercase">AÇÃO: {manchetes[0].efeito}</p></div>
            </div>
          </div>
        )}

        {/* MENU PRINCIPAL */}
        <div className={`flex flex-wrap gap-2 mt-6 ${leilao ? 'opacity-50 pointer-events-none' : ''}`}>
          <button onClick={() => setAbaPrincipal('CARTEIRA')} className={`flex-1 py-3 px-2 rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all ${abaPrincipal === 'CARTEIRA' ? 'bg-emerald-600 text-white shadow-lg' : 'bg-slate-900 text-slate-500 border border-slate-800'}`}>Operações</button>
          <button onClick={() => setAbaPrincipal('MEUS_ATIVOS')} className={`flex-1 py-3 px-2 rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all ${abaPrincipal === 'MEUS_ATIVOS' ? 'bg-emerald-600 text-white shadow-lg' : 'bg-slate-900 text-slate-500 border border-slate-800'}`}>Meus Ativos</button>
          <button onClick={() => setAbaPrincipal('FINANCAS')} className={`flex-1 py-3 px-2 rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all ${abaPrincipal === 'FINANCAS' ? 'bg-purple-600 text-white shadow-lg' : 'bg-slate-900 text-slate-500 border border-slate-800'}`}>Dívidas & Extrato</button>
        </div>

        <div className={leilao ? 'opacity-50 pointer-events-none' : ''}>
          
          {abaPrincipal === 'CARTEIRA' && (
            <div className="space-y-4">
                <section className="bg-slate-900 p-5 rounded-4xl shadow-lg border border-slate-800 mt-4">
                  <h3 className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-4">Enviar Pix</h3>
                  <form onSubmit={realizarTransferencia} className="space-y-3">
                      <select value={destinatarioId} onChange={(e)=>setDestinatarioId(e.target.value)} required className="w-full p-4 bg-slate-950 border border-slate-800 rounded-2xl text-white text-xs font-bold outline-none">
                        <option value="">Para quem?</option><option value="Banco">🏛️ O Estado</option>
                        {outrosJogadores.map(j => <option key={j.id} value={j.id}>👤 {j.nome}</option>)}
                      </select>
                      <input type="number" value={valorPix} onChange={(e)=>setValorPix(e.target.value)} placeholder="Valor R$" className="w-full p-4 bg-slate-950 border border-slate-800 rounded-2xl text-emerald-400 font-mono font-bold text-xl outline-none" />
                      <button type="submit" disabled={isRequesting} className="w-full py-4 bg-emerald-600 text-white font-black text-xs uppercase rounded-2xl shadow-lg transition-all">{isRequesting ? 'Processando...' : 'CONFIRMAR ENVIO'}</button>
                  </form>
                  <button onClick={solicitarProLabore} disabled={isRequesting} className="w-full mt-3 py-4 border-2 border-dashed border-emerald-900/50 text-emerald-500 font-black text-[10px] uppercase rounded-2xl hover:bg-emerald-950/20 transition-all">💰 Resgatar Salário (Início)</button>
                  
                  {jogador.licitacoes && jogador.licitacoes.length > 0 && (
                    <button onClick={solicitarLucroLicitacao} disabled={isRequesting} className="w-full mt-3 py-4 bg-amber-600/20 text-amber-500 border border-amber-900/50 font-black text-[10px] uppercase rounded-2xl hover:bg-amber-600/30 transition-all shadow-[0_0_15px_rgba(245,158,11,0.1)]">
                      📜 Solicitar Lucro de Licitação
                    </button>
                  )}
                </section>

                <section className="bg-slate-900 p-5 rounded-4xl shadow-lg border border-slate-800 mt-4">
                  <div className="flex items-center gap-2 mb-4"><span className="text-blue-500 text-xl">📈</span><h3 className="text-xs font-bold text-slate-300 uppercase tracking-widest">Fundo DI (Investimentos)</h3></div>
                  <form className="space-y-4">
                    <div className="relative"><span className="absolute left-4 top-1/2 -translate-y-1/2 text-lg font-black text-slate-500">R$</span><input type="number" value={valorInvestimento} onChange={(e) => setValorInvestimento(e.target.value)} required placeholder="0,00" className="w-full pl-12 pr-4 py-4 bg-slate-950 text-white rounded-2xl font-black text-xl font-mono border border-slate-800 focus:border-blue-500 outline-none" /></div>
                    <div className="grid grid-cols-2 gap-2">
                      <button disabled={isInvestindo || salaDados?.poupancaTrancada} onClick={(e) => gerirFundo('RESGATAR', e)} className="w-full py-4 bg-slate-800 hover:bg-slate-700 text-slate-300 font-black text-[10px] uppercase tracking-widest rounded-2xl disabled:opacity-50 transition-all">{salaDados?.poupancaTrancada ? '🔒 Bloqueado' : 'Resgatar'}</button>
                      <button disabled={isInvestindo} onClick={(e) => gerirFundo('APLICAR', e)} className="w-full py-4 bg-blue-600 hover:bg-blue-500 text-white font-black text-[10px] uppercase tracking-widest rounded-2xl disabled:opacity-50 transition-all">Aplicar</button>
                    </div>
                  </form>
                </section>

                <section className="bg-indigo-950/20 p-5 rounded-4xl border border-indigo-900/40 shadow-xl">
                  <h3 className="text-[10px] font-black text-indigo-400 uppercase tracking-widest mb-4">Crédito BNDES</h3>
                  <form onSubmit={solicitarBNDES} className="space-y-3">
                     <input type="number" value={valorBndes} onChange={(e)=>setValorBndes(e.target.value)} placeholder={`Limite: R$ ${formatBRL(patrimonioTotal * 0.3)}`} className="w-full p-4 bg-slate-950 border border-indigo-900/50 rounded-2xl text-indigo-400 font-mono font-bold text-xl outline-none" />
                     <button type="submit" disabled={isRequesting} className="w-full py-4 bg-indigo-600 hover:bg-indigo-500 transition-all text-white font-black text-xs uppercase rounded-2xl shadow-lg">Simular & Solicitar</button>
                  </form>
                </section>

                {lotesTesouro.length > 0 && (
                   <section className="bg-slate-900 p-5 rounded-4xl border border-slate-800 shadow-xl">
                     <h3 className="text-[10px] font-black text-emerald-500 uppercase tracking-widest mb-4">Tesouro Direto Disponível</h3>
                     {lotesTesouro.map(lote => (
                       <div key={lote.id} className="bg-slate-950 p-4 rounded-xl border border-emerald-900/30 flex justify-between items-center mb-2">
                         <div>
                           <p className="text-white font-bold text-xs">{lote.nome}</p>
                           <p className="text-[9px] text-slate-400 uppercase mt-1">R$ {formatBRL(lote.valorInvestido)} | Prazo: {lote.duracaoTurnos}x | Cotas: {lote.quantidadeDisponivel ?? '∞'}</p>
                         </div>
                         <button onClick={() => comprarTesouro(lote)} disabled={isRequesting} className="bg-emerald-600 hover:bg-emerald-500 transition-all text-white px-3 py-2 rounded-lg text-[9px] font-black uppercase">Comprar</button>
                       </div>
                     ))}
                   </section>
                )}

                <section className="bg-slate-900 p-5 rounded-4xl border border-slate-800 shadow-xl">
                  <h3 className="text-[10px] font-black text-slate-300 uppercase tracking-widest mb-4 flex items-center gap-2">
                    <span className="text-lg">🏛️</span> Governo & Impostos
                  </h3>
                  
                  <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 mb-4 overflow-hidden relative">
                    <p className="text-[8px] text-slate-500 uppercase tracking-widest mb-2 text-center">Roleta de Alíquotas</p>
                    <div className="flex justify-between items-center relative z-10 px-2">
                      {ROLETA_ALIQUOTAS.map((val, idx) => {
                        const isAtual = idx === (salaDados?.aliquotaIndex || 0);
                        return (
                          <div key={idx} className={`w-8 h-8 rounded-full flex items-center justify-center text-[10px] font-black transition-all ${isAtual ? 'bg-emerald-500 text-white shadow-[0_0_10px_#10B981] scale-125 z-10' : 'bg-slate-800 text-slate-500'}`}>
                            {val}%
                          </div>
                        )
                      })}
                    </div>
                    <div className="absolute top-1/2 left-0 right-0 h-0.5 bg-slate-800 -translate-y-1/2 mt-1"></div>
                  </div>
                  
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button disabled={isRequesting} onClick={() => usarRoleta('IR')} className="py-3 bg-red-900/30 text-red-400 hover:bg-red-900/50 rounded-xl text-[9px] font-bold uppercase tracking-widest border border-red-900/50 transition-colors">
                      Pagar I.R.
                    </button>
                    <button disabled={isRequesting} onClick={() => usarRoleta('FIANCA')} className="py-3 bg-amber-900/30 text-amber-400 hover:bg-amber-900/50 rounded-xl text-[9px] font-bold uppercase tracking-widest border border-amber-900/50 transition-colors">
                      Pagar Fiança
                    </button>
                    <button disabled={isRequesting} onClick={() => usarRoleta('AUXILIO')} className="py-3 bg-emerald-900/30 text-emerald-400 hover:bg-emerald-900/50 rounded-xl text-[9px] font-bold uppercase tracking-widest border border-emerald-900/50 transition-colors">
                      Receber Auxílio
                    </button>
                  </div>
                </section>
            </div>
          )}

          {abaPrincipal === 'MEUS_ATIVOS' && (
            <div className="space-y-4 mt-4">
                
                {meuTesouro.length > 0 && (
                    <section className="bg-slate-900 p-5 rounded-3xl border border-slate-800 shadow-lg mb-4">
                        <h3 className="text-xs font-bold text-emerald-400 uppercase tracking-widest mb-4">Meus Títulos Públicos</h3>
                        <div className="space-y-3">
                            {meuTesouro.map(t => {
                                const pagas = Number(t.duracaoTurnos) - Number(t.turnosRestantes);
                                const bolinhas = [];
                                for (let i = 0; i < Number(t.duracaoTurnos); i++) {
                                    bolinhas.push(<span key={i} className={`inline-block w-2 h-2 rounded-full mx-0.5 ${i < pagas ? 'bg-emerald-500 shadow-[0_0_5px_#10B981]' : 'bg-slate-700'}`}></span>);
                                }
                                const isVencido = Number(t.turnosRestantes) <= 0;
                                return (
                                    <div key={t.id} className="bg-slate-950 p-4 rounded-2xl border border-slate-800">
                                        <div className="flex justify-between items-start mb-2">
                                            <div>
                                                <p className="text-[11px] font-bold text-white uppercase">{t.nome}</p>
                                                <p className="text-[9px] text-slate-400 mt-1 uppercase tracking-widest">Principal: R$ {formatBRL(t.valorInvestido)}</p>
                                            </div>
                                            <div className="text-right">
                                                <div className="mb-1">{bolinhas}</div>
                                                <p className="text-[8px] text-slate-500 uppercase">Faltam {Math.max(0, Number(t.turnosRestantes))} saques</p>
                                            </div>
                                        </div>
                                        <div className="pt-3 mt-3 border-t border-slate-800 text-right">
                                            {isVencido ? (
                                                <p className="text-[9px] text-emerald-400 font-bold uppercase tracking-widest mt-2">Pronto para saque (Peça o Pró-Labore)</p>
                                            ) : (
                                                <button onClick={() => resgatarTesouroAntecipado(t)} disabled={isRequesting} className="text-[9px] text-red-400 hover:text-red-300 uppercase tracking-widest font-bold underline transition-colors">
                                                  Resgatar com Deságio (-{ROLETA_ALIQUOTAS[salaDados?.aliquotaIndex || 0]}%)
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                    </section>
                )}

                <section className="bg-slate-900 p-5 rounded-3xl border border-slate-800 shadow-lg">
                  <h3 className="text-xs font-bold text-slate-300 uppercase tracking-widest mb-4">Minha Carteira Física</h3>
                  {jogador.inventario && jogador.inventario.length > 0 ? (
                    <div className="grid grid-cols-2 gap-3">
                      {[...jogador.inventario].map((propKey: string) => {
                          const prop = propDataTyped[propKey];
                          return (
                            <button key={propKey} onClick={() => setPropriedadeSelecionadaKey(propKey)} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between text-left aspect-square relative overflow-hidden">
                              <div className="absolute top-0 inset-x-0 h-1" style={{ backgroundColor: jogador.cor }}></div>
                              <div><h4 className="text-[11px] font-bold text-slate-200 mt-1">{prop?.nome}</h4><p className="text-[8px] font-bold uppercase text-slate-500 mt-1">{prop?.tipo}</p></div>
                              <p className="font-mono font-bold text-[10px] text-emerald-400">R$ {formatBRL(calcularValorInflacionado(prop?.preco, salaDados?.inflacaoAcumulada))}</p>
                            </button>
                          );
                      })}
                    </div>
                  ) : <div className="py-6 text-center bg-slate-950 rounded-xl border border-slate-800 border-dashed"><p className="text-[10px] text-slate-500 uppercase">Vazia</p></div>}
                </section>

                {/* NOVO BLOCO: Exibe as propriedades que estão em licitação */}
                {jogador.licitacoes && jogador.licitacoes.length > 0 && (
                  <div className="mt-4 border-t border-slate-800 pt-4">
                    <h4 className="text-[10px] font-bold text-amber-500 uppercase tracking-widest mb-3">Em Licitação Governamental</h4>
                    <div className="grid grid-cols-2 gap-3">
                      {jogador.licitacoes.map((propKey: string) => {
                          const prop = propDataTyped[propKey];
                          return (
                            <div key={propKey} className="bg-slate-950 border border-amber-900/30 rounded-2xl p-4 flex flex-col justify-between text-left opacity-70">
                              <div>
                                <h4 className="text-[11px] font-bold text-slate-400 mt-1">{prop?.nome}</h4>
                                <p className="text-[8px] font-bold uppercase text-slate-600 mt-1">{prop?.tipo}</p>
                              </div>
                              <p className="font-mono font-bold text-[9px] text-amber-500 mt-2">Rendendo passivamente...</p>
                            </div>
                          );
                      })}
                    </div>
                  </div>
                )}

                <section className="bg-slate-900 p-5 rounded-3xl border border-slate-800 shadow-lg">
                  <h3 className="text-xs font-bold text-rose-400 uppercase tracking-widest mb-4">Mercado Corporativo (Outros)</h3>
                  <p className="text-[9px] text-slate-500 uppercase tracking-widest mb-4">Acesse as empresas abaixo para lançar compras hostis.</p>
                  <div className="grid grid-cols-2 gap-3">
                    {outrosJogadores.flatMap(j => (j.inventario || []).map((propKey: string) => ({ propKey, dono: j }))).map(({propKey, dono}) => {
                        const prop = propDataTyped[propKey];
                        return (
                          <button key={propKey} onClick={() => setPropriedadeSelecionadaKey(propKey)} className="bg-slate-950 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between text-left aspect-square relative overflow-hidden">
                            <div className="absolute top-0 inset-x-0 h-1" style={{ backgroundColor: dono.cor }}></div>
                            <div>
                              <span className="text-[8px] font-black uppercase tracking-widest mb-1 block" style={{ color: dono.cor }}>Dono: {dono.nome}</span>
                              <h4 className="text-[11px] font-bold text-slate-400 mt-1">{prop?.nome}</h4>
                            </div>
                            <p className="font-mono font-bold text-[10px] text-slate-500">R$ {formatBRL(prop?.preco)}</p>
                          </button>
                        );
                    })}
                  </div>
                </section>
            </div>
          )}

          {abaPrincipal === 'FINANCAS' && (
            <div className="mt-4 space-y-4">
               <section className="bg-slate-900 p-5 rounded-3xl border border-slate-800 shadow-lg">
                  <h3 className="text-xs font-bold text-rose-400 uppercase tracking-widest mb-4 flex items-center gap-2"><span>🧾</span> Títulos a Pagar</h3>
                  {dividasAtivas.filter(d => d.devedorId === jogadorId).length > 0 ? (
                    <div className="space-y-3">
                      {dividasAtivas.filter(d => d.devedorId === jogadorId).map(d => (
                        <div key={d.id} className="bg-slate-950 p-4 rounded-xl border border-rose-900/50 shadow-lg">
                            <p className="text-[10px] text-slate-400 uppercase tracking-widest mb-1">Dívida com <span className="text-white font-bold">{d.credorNome}</span></p>
                            <div className="flex justify-between items-center mb-3">
                              <p className="font-mono font-black text-rose-400 text-lg">R$ {formatBRL(d.valorParcela)}</p>
                              <span className="text-[9px] bg-slate-900 px-2 py-1 rounded text-slate-400">Falta {d.parcelasTotal - d.parcelasPagas}x</span>
                            </div>
                            {d.tipo !== 'BNDES' && <button onClick={() => pagarParcela(d)} disabled={isRequesting} className="w-full py-3 bg-rose-600 hover:bg-rose-500 transition-colors text-white rounded-lg text-[10px] font-bold uppercase">Pagar Parcela Manual</button>}
                            {d.tipo === 'BNDES' && <p className="text-[9px] text-rose-500 italic text-center uppercase">Debitado automaticamente no Pró-Labore</p>}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[10px] text-slate-500 uppercase tracking-widest text-center py-4 bg-slate-950 rounded-xl border border-dashed border-slate-800">Sem dívidas a pagar</p>
                  )}
               </section>

               <section className="bg-slate-900 p-5 rounded-3xl border border-slate-800 shadow-lg mt-4">
                <h3 className="text-xs font-bold text-emerald-400 uppercase tracking-widest mb-4 flex items-center gap-2"><span>📝</span> Emitir Título de Dívida</h3>
                <form onSubmit={emitirTituloDivida} className="space-y-3">
                  <select value={dividaDevedorId} onChange={(e) => setDividaDevedorId(e.target.value)} required className="w-full p-3 bg-slate-950 text-white rounded-xl font-bold text-xs border border-slate-800 outline-none"><option value="">Cobrar de...</option>{outrosJogadores.map(dest => <option key={dest.id} value={dest.id}>{dest.nome}</option>)}</select>
                  <div className="grid grid-cols-2 gap-2">
                    <div><label className="text-[9px] font-bold text-slate-500 uppercase px-1">Total (R$)</label><input type="number" value={dividaValorTotal} onChange={(e) => setDividaValorTotal(e.target.value)} required placeholder="0,00" className="w-full p-3 bg-slate-950 text-white rounded-xl font-mono text-sm border border-slate-800 outline-none" /></div>
                    <div><label className="text-[9px] font-bold text-slate-500 uppercase px-1">Parcelas</label><select value={dividaParcelas} onChange={(e) => setDividaParcelas(e.target.value)} className="w-full p-3 bg-slate-950 text-white rounded-xl font-mono text-sm border border-slate-800 outline-none">{[1,2,3,4,5,6,10,12].map(n => <option key={n} value={n}>{n}x</option>)}</select></div>
                  </div>
                  <button disabled={isRequesting} type="submit" className="w-full py-4 bg-emerald-600 hover:bg-emerald-500 transition-all text-white rounded-xl text-[10px] font-black uppercase tracking-widest disabled:opacity-50">Emitir Carnê</button>
                </form>
               </section>

               <section className="bg-slate-900 p-5 rounded-3xl border border-slate-800 shadow-lg mt-4">
                 <h3 className="text-xs font-bold text-slate-300 uppercase tracking-widest mb-4 flex items-center gap-2"><span>📜</span> Extrato da Conta</h3>
                 {transacoes.length > 0 ? (
                   <div className="space-y-2">
                     {transacoes.map(t => {
                       const isDebito = t.descricao.includes('PIX para') || t.descricao.includes('Compra') || t.descricao.includes('Pagamento') || t.descricao.includes('Cobrou') || t.descricao.includes('Quebra de Contrato');
                       return (
                       <div key={t.id} className="bg-slate-950 p-3 rounded-xl border border-slate-800 flex flex-col gap-1">
                         <p className="text-[10px] text-white uppercase truncate">{t.descricao}</p>
                         <div className="flex justify-between items-center"><span className="text-[8px] text-slate-500">{new Date(t.criadaEm).toLocaleTimeString()}</span><span className={`text-xs font-mono font-bold ${isDebito && !t.descricao.includes('Quebra de Contrato') ? 'text-rose-400' : 'text-emerald-400'}`}>{isDebito && !t.descricao.includes('Quebra de Contrato') ? '-' : '+'} R$ {formatBRL(t.valor)}</span></div>
                       </div>
                     )})}
                   </div>
                 ) : <p className="text-[10px] text-slate-500 uppercase tracking-widest text-center py-4 bg-slate-950 rounded-xl border border-dashed border-slate-800">Sem histórico</p>}
               </section>
            </div>
          )}
        </div>
        
        {/* MODAL DA ESCRITURA UNIVERSAL */}
        {propSelecionada && propriedadeSelecionadaKey && (
           <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-sm" onClick={() => setPropriedadeSelecionadaKey(null)}>
              <div className="bg-slate-900 border-2 border-slate-700 rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl flex flex-col max-h-[90vh] animate-in zoom-in-95" onClick={e => e.stopPropagation()}>
                 
                 <div className="bg-slate-950 p-6 text-center border-b border-slate-800 shrink-0">
                    <h2 className="text-xl font-black text-white uppercase">{propSelecionada!.nome}</h2>
                    <p className="text-[10px] font-bold text-emerald-500 uppercase mt-1">{propSelecionada!.tipo}</p>
                 </div>
                 
                 <div className="bg-slate-900 p-4 flex justify-between items-center border-b border-slate-800 px-8 shrink-0">
                    <span className="text-[10px] font-bold text-slate-500 uppercase">Valor de Mercado</span>
                    <span className="text-2xl font-mono font-black text-emerald-400">R$ {formatBRL(calcularValorInflacionado(propriedadeSelecionadaData?.preco, salaDados?.inflacaoAcumulada))}</span>
                 </div>
                 
                 <div className="overflow-y-auto scrollbar-hide p-6 space-y-4">
                    
                    {/* 1. DADOS DE RENDIMENTO E EXPANSÃO (APENAS NÃO-MULTINACIONAIS) */}
                    {propSelecionada!.tipo !== 'Multinacional' ? (
                       <>
                          <div className="grid grid-cols-2 gap-4">
                             <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800 text-center">
                                <p className="text-[8px] font-bold text-slate-500 uppercase mb-1">Custo de Melhoria</p>
                                <p className="text-xs font-mono text-white">R$ {formatBRL(getCustoMelhoria(propSelecionada!, (jogador?.niveisPropriedade?.[propriedadeSelecionadaKey] || 1)))}</p>
                             </div>
                             <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800 text-center">
                                <p className="text-[8px] font-bold text-emerald-500 uppercase mb-1">
                                   {propSelecionada!.tipo === 'Residencial' ? 'Aluguel Atual' : 'Produção Atual'}
                                </p>
                                <p className="text-xs font-mono text-emerald-400 font-bold">
                                   R$ {calcularLucroAtual(propSelecionada!, (jogador?.niveisPropriedade?.[propriedadeSelecionadaKey] || 1))}
                                </p>
                             </div>
                          </div>
                          
                          {/* SEÇÃO DE EXPANSÃO PARA O DONO */}
                          {isDono && (
                            <div className="bg-slate-950 p-4 rounded-xl border border-amber-900/40 mt-4">
                              <div className="flex justify-between items-center mb-2">
                                <span className="text-[10px] font-bold text-amber-500 uppercase">
                                   Nível Atual: {jogador?.niveisPropriedade?.[propriedadeSelecionadaKey] || 1}
                                </span>
                              </div>
                              
                              <div className="flex justify-center gap-1 mb-4">
                                {Array.from({ length: nivelMaximo }, (_, i) => i + 1).map(n => (
                                   <div key={n} className={`flex-1 h-2 rounded-full ${n <= (jogador?.niveisPropriedade?.[propriedadeSelecionadaKey] || 1) ? 'bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.5)]' : 'bg-slate-800'}`}></div>
                                ))}
                              </div>
                              
                              {(jogador?.niveisPropriedade?.[propriedadeSelecionadaKey] || 1) < nivelMaximo ? (
                                <button disabled={isRequesting} onClick={() => executarExpansao(propriedadeSelecionadaKey)} className="w-full py-3 bg-amber-600 hover:bg-amber-500 text-white font-black text-[10px] uppercase rounded-lg shadow-lg flex flex-col items-center gap-1">
                                  <span>🏗️ Expandir Nível</span>
                                  <span className="text-[8px] opacity-80 uppercase font-mono">
                                    Custo: {regrasPontosExpansao[propSelecionada!.tipo]?.[(jogador?.niveisPropriedade?.[propriedadeSelecionadaKey] || 1) + 1] || 0} Pts + R$ {formatBRL(getCustoMelhoria(propSelecionada!, (jogador?.niveisPropriedade?.[propriedadeSelecionadaKey] || 1)))}
                                  </span>
                                </button>
                              ) : (
                                <p className="text-xs font-bold text-slate-500 uppercase text-center py-2">Ativo em Potencial Máximo</p>
                              )}
                            </div>
                          )}
                       </>
                    ) : (
                       /* 2. DISTRIBUIÇÃO DE DIVIDENDOS (APENAS MULTINACIONAIS) */
                       <div className="p-4 bg-slate-950 rounded-2xl border border-slate-800 text-center">
                          <p className="text-[9px] font-bold text-emerald-500 uppercase mb-2">Distribuição de Dividendos</p>
                          <div className="space-y-3">
                             <div className="flex justify-between text-xs border-b border-slate-800 pb-2">
                                <span className="text-slate-400">1 Ação</span>
                                <span className="text-white font-mono font-bold">Dados x R$ {formatBRL(propSelecionada!.lucro_1_acao || propSelecionada!.lucro_acao || 0)}</span>
                             </div>
                          </div>
                       </div>
                    )}

                    {/* 3. AÇÕES DE VENDA E LICITAÇÃO (PARA TODOS OS TIPOS, SE FOR O DONO) */}
                    {isDono && (
                       <div className="pt-4 border-t border-slate-800 space-y-4">
                          {propSelecionada!.tipo !== 'Multinacional' && (
                             <button onClick={() => colocarEmLicitacao(propriedadeSelecionadaKey)} className="w-full py-4 bg-amber-900/40 border border-amber-900/50 text-amber-500 font-black text-xs uppercase rounded-xl">🏛️ Enviar para Licitação</button>
                          )}
                          <form onSubmit={solicitarTransferenciaImovel} className="space-y-3">
                             <p className="text-[10px] font-bold text-slate-400 uppercase">Transferir Titularidade</p>
                             <select value={transferirPara} onChange={e => setTransferirPara(e.target.value)} required className="w-full p-3 bg-slate-950 text-white rounded-xl text-xs border border-slate-800"><option value="">Vender / Passar para...</option>{outrosJogadores.map(j => <option key={j.id} value={j.id}>{j.nome}</option>)}</select>
                             <select value={quemPagaTaxa} onChange={e => setQuemPagaTaxa(e.target.value as any)} required className="w-full p-3 bg-slate-950 text-emerald-400 rounded-xl text-xs border border-slate-800"><option value="VENDEDOR">Eu pagarei o ITBI</option><option value="COMPRADOR">O Comprador pagará o ITBI</option></select>
                             <button disabled={isRequesting} type="submit" className="w-full py-4 bg-emerald-600 text-white font-black text-xs uppercase rounded-xl">SOLICITAR CONTRATO</button>
                          </form>
                       </div>
                    )}

                    {/* 4. AQUISIÇÃO HOSTIL (SE NÃO FOR O DONO E ALGUÉM FOR) */}
                    {!isDono && outrosJogadores.some(j => (j.inventario || []).includes(propriedadeSelecionadaKey)) && (
                       <div className="pt-4 border-t border-slate-800">
                          <p className="text-[10px] text-slate-500 uppercase tracking-widest text-center mb-3">Ações de Mercado Secundário</p>
                          <button disabled={isRequesting} onClick={() => iniciarAquisicaoHostil(propriedadeSelecionadaKey, outrosJogadores.find(j => (j.inventario || []).includes(propriedadeSelecionadaKey))?.id!)} className="w-full py-4 bg-rose-950/40 border border-rose-900/50 text-rose-500 hover:bg-rose-900/60 font-black text-xs uppercase rounded-xl transition-all">
                             ⚔️ Lançar Aquisição Hostil
                          </button>
                          <p className="text-[9px] text-slate-500 text-center mt-2">Custo do Bloqueio: R$ {formatBRL(calcularValorInflacionado(propriedadeSelecionadaData?.preco, salaDados?.inflacaoAcumulada) * 3)}</p>
                       </div>
                    )}

                 </div>
                 <div className="p-4 bg-slate-950 flex shrink-0 border-t border-slate-800"><button onClick={() => setPropriedadeSelecionadaKey(null)} className="w-full py-3 bg-slate-800 hover:bg-slate-700 transition-colors text-white font-bold text-[10px] uppercase rounded-xl">Fechar</button></div>
              </div>
           </div>
        )}

        {/* MODAL DE OBJETIVO */}
        {modalObjetivos && (
          <div className="fixed inset-0 z-110 flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-sm" onClick={() => setModalObjetivos(false)}>
            <div className="bg-slate-900 border-2 border-blue-500/50 rounded-4xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95" onClick={e => e.stopPropagation()}>
              
              <div className="bg-slate-950 p-6 text-center border-b border-slate-800">
                <h2 className="text-xl font-black text-white uppercase">{jogador?.objetivo?.titulo || 'Objetivo Secreto'}</h2>
                <p className="text-[10px] text-blue-400 font-bold uppercase tracking-widest mt-1">Checklist de Vitória</p>
              </div>

              <div className="p-6 space-y-3">
                {jogador?.objetivo?.tarefas?.map((tarefa: string, index: number) => {
                  const concluida = jogador?.tarefasConcluidas?.[index] || false;
                  return (
                    <button key={index} onClick={() => toggleTarefa(index)} className={`w-full text-left p-4 rounded-xl border flex gap-3 transition-colors ${concluida ? 'bg-blue-900/20 border-blue-500/50' : 'bg-slate-950 border-slate-800 hover:border-slate-700'}`}>
                      <div className={`w-5 h-5 rounded flex items-center justify-center shrink-0 mt-0.5 ${concluida ? 'bg-blue-500 text-white' : 'bg-slate-800'}`}>
                        {concluida && "✓"}
                      </div>
                      <span className={`text-xs font-medium leading-relaxed ${concluida ? 'text-blue-300 line-through opacity-70' : 'text-slate-300'}`}>{tarefa}</span>
                    </button>
                  )
                })}
              </div>

              <div className="p-6 bg-slate-950 border-t border-slate-800 space-y-3">
                {jogador?.tarefasConcluidas?.every((t: boolean) => t === true) && !jogador?.declarouVitoria && (
                  <button onClick={declararVitoria} className="w-full py-4 bg-amber-500 hover:bg-amber-600 text-amber-950 font-black text-sm uppercase tracking-widest rounded-xl shadow-[0_0_20px_rgba(245,158,11,0.4)] animate-pulse">
                    🚨 Declarar Vitória 🚨
                  </button>
                )}
                
                {jogador?.declarouVitoria ? (
                  <div className="text-center p-3 bg-amber-950/30 border border-amber-500/30 rounded-xl text-amber-500 text-xs font-bold uppercase">Em auditoria pelo Estado...</div>
                ) : (
                  <button onClick={() => setModalObjetivos(false)} className="w-full py-4 bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs uppercase rounded-xl transition-all">Fechar Pasta</button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
