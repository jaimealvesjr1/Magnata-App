import { useState, useRef, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { doc, updateDoc, increment, writeBatch, arrayRemove, arrayUnion, deleteDoc, addDoc, collection, setDoc, deleteField } from 'firebase/firestore';
import { db } from '../config/firebase';
import propriedadesData from '../data/propriedades.json';
import manchetesData from '../data/manchetes.json';
import toast from 'react-hot-toast';
import { formatBRL, calcularPatrimonio, calcularValorInflacionado } from '../utils';
import { useSalaGeral, useEstadoBurocracia } from '../hooks/useBancoData';
import type { Propriedade } from '../types';

const ROLETA_ALIQUOTAS = [0, 5, 10, 20, 25, 15, 1];
const propDataTyped = propriedadesData as Record<string, Propriedade>;

export default function PainelBanco() {
  const { salaId } = useParams();
  const navigate = useNavigate();

  const { salaDados, jogadores, leilao, manchetesVigentes } = useSalaGeral(salaId);
  const { solicitacoesEstado, salariosPendentes, transferenciasPendentes, transacoesGlobais, aquisicoesHostis, tesouroLotes, dividasAtivas } = useEstadoBurocracia(salaId);
  const inadimplentes = jogadores.filter(j => j.saldo < 0);

  const [abaInterna, setAbaInterna] = useState<'CAIXA' | 'CARTORIO' | 'JORNAL'>('CAIXA');
  const [jogadorParaVenda, setJogadorParaVenda] = useState('');
  const [moedaInjecao, setMoedaInjecao] = useState<'SALDO' | 'PONTOS'>('SALDO');
  const [valorTransacao, setValorTransacao] = useState('');
  const [jogadorAlvo, setJogadorAlvo] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [propParaVenda, setPropParaVenda] = useState('');
  const [taxaSelic, setTaxaSelic] = useState('');
  const [leilaoProp, setLeilaoProp] = useState('');
  const [leilaoLanceInicial, setLeilaoLanceInicial] = useState('');
  const [leilaoTempo, setLeilaoTempo] = useState('90');

  const [tesouroValor, setTesouroValor] = useState('500000');
  const [tesouroPrazo, setTesouroPrazo] = useState('3');
  const [tesouroTipo, setTesouroTipo] = useState<'PREFIXADO' | 'POSFIXADO'>('PREFIXADO');
  const [tesouroQuantidade, setTesouroQuantidade] = useState('10');
  const [tesouroNome, setTesouroNome] = useState('');

  const [confiscoJogador, setConfiscoJogador] = useState('');
  const [confiscoPropriedade, setConfiscoPropriedade] = useState('');

  const jogadoresRankeados = [...jogadores].sort((a, b) => calcularPatrimonio(b) - calcularPatrimonio(a));

  const registrarLog = async (descricao: string, valor: number, envolvidos: string[]) => {
    await addDoc(collection(db, 'partidas', salaId!, 'transacoes'), { descricao, valor, envolvidos, criadaEm: new Date().toISOString() });
  };

  const girarRoleta = async () => {
    const novoIndex = ((salaDados?.aliquotaIndex || 0) + 1) % 7;
    await updateDoc(doc(db, 'partidas', salaId!), { aliquotaIndex: novoIndex });
    return ROLETA_ALIQUOTAS[novoIndex];
  };

  const iniciarPartida = async () => {
    if (!salaId) return;
    await updateDoc(doc(db, 'partidas', salaId), { status: 'ATIVA' });
  };

  const encerrarPartida = async () => {
    if (!window.confirm("Encerrar a partida e gerar pódio?")) return;
    await updateDoc(doc(db, 'partidas', salaId!), { status: 'FINALIZADA', finalizadaEm: new Date().toISOString() });
  };

  const julgarVitoria = async (jogId: string, aprovado: boolean) => {
    if (aprovado) {
      await updateDoc(doc(db, 'partidas', salaId!), { status: 'FINALIZADA', finalizadaEm: new Date().toISOString() });
    } else {
      await updateDoc(doc(db, 'partidas', salaId!, 'jogadores', jogId), { declarouVitoria: false });
      toast.success("Vitória rejeitada. O jogador foi desmentido e o jogo continua!");
    }
  };

  const leilaoRef = useRef(leilao);
  useEffect(() => { leilaoRef.current = leilao; }, [leilao]);
  const [tempoLeilao, setTempoLeilao] = useState(0);

  useEffect(() => {
      if (!leilao) return;
      const interval = setInterval(() => {
          const diff = Math.floor((new Date(leilaoRef.current.encerraEm).getTime() - Date.now()) / 1000);
          setTempoLeilao(diff > 0 ? diff : 0);
          
          if (diff <= 0 && leilaoRef.current.ativo) {
              clearInterval(interval);
              const l = leilaoRef.current;
              if (!l.maiorLicitanteId) {
                 updateDoc(doc(db, 'partidas', salaId!, 'leilao', 'atual'), { ativo: false });
              } else {
                 const batch = writeBatch(db);
                 batch.update(doc(db, 'partidas', salaId!, 'jogadores', l.maiorLicitanteId), { inventario: arrayUnion(l.propriedadeKey), saldo: increment(-l.lanceAtual) });
                 batch.update(doc(db, 'partidas', salaId!, 'leilao', 'atual'), { ativo: false });
                 batch.commit();
                 toast.success("Pregão encerrado automaticamente!");
              }
          }
      }, 1000);
      return () => clearInterval(interval);
  }, [leilao?.encerraEm]);

  const emitirTesouroPersonalizado = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsProcessing(true);
    try {
      const v = Number(tesouroValor);
      const p = Number(tesouroPrazo);
      const q = Number(tesouroQuantidade);
      if (v <= 0 || p <= 0 || q <= 0) return toast.error("Valores inválidos.");

      const taxaRoleta = ROLETA_ALIQUOTAS[salaDados?.aliquotaIndex || 0];
      const rendimento = taxaRoleta * 2; 
      
      // NOVA LÓGICA DE NOME: Junta o nome personalizado com o tipo de rendimento
      const nomeBase = tesouroTipo === 'PREFIXADO' ? `Pré-Fixado (${rendimento}%)` : `Pós-Fixado (Selic+)`;
      const nomeFinal = tesouroNome.trim() !== '' 
        ? `${tesouroNome.trim()} - ${nomeBase}` 
        : `Tesouro Nacional - ${nomeBase}`; // Fallback se não preencherem nada

      await addDoc(collection(db, 'partidas', salaId!, 'tesouro'), {
        nome: nomeFinal,
        valorInvestido: v,
        duracaoTurnos: p,
        tipoRendimento: tesouroTipo,
        rendimentoFixo: tesouroTipo === 'PREFIXADO' ? rendimento : null,
        quantidadeTotal: q,         
        quantidadeDisponivel: q,   
        ativo: true,
        criadoEm: new Date().toISOString()
      });
      
      await girarRoleta(); 
      await registrarLog(`Emissão de Títulos: ${nomeFinal} por R$ ${formatBRL(v)} (${q} cotas)`, 0, ['TODOS']);
      toast.success("Lote emitido no mercado!");
      
      setTesouroNome('');
    } catch (e) { toast.error("Erro na emissão."); } finally { setIsProcessing(false); }
  };

  const encerrarTesouro = async (id: string) => {
    await updateDoc(doc(db, 'partidas', salaId!, 'tesouro', id), { ativo: false });
    toast.success("Lote recolhido do mercado.");
  };

  const processarSolicitacaoEstado = async (sol: any, acao: 'APROVAR' | 'REJEITAR') => {
    const solRef = doc(db, 'partidas', salaId!, 'solicitacoes_estado', sol.id);
    if (acao === 'REJEITAR') { await deleteDoc(solRef); return toast.error("Rejeitado."); }

    try {
      const batch = writeBatch(db);
      const jogRef = doc(db, 'partidas', salaId!, 'jogadores', sol.jogadorId);
      const salaRef = doc(db, 'partidas', salaId!);
      const novoIndexRoleta = ((salaDados?.aliquotaIndex || 0) + 1) % 7; 
      
      if (sol.tipo === 'BNDES') {
        batch.update(jogRef, { saldo: increment(sol.valorSolicitado) });
        const dividaRef = doc(collection(db, 'partidas', salaId!, 'dividas'));
        batch.set(dividaRef, {
          credorId: 'BANCO', credorNome: 'BNDES', devedorId: sol.jogadorId, devedorNome: sol.jogadorNome,
          valorTotal: sol.valorTotal, parcelasTotal: sol.parcelas, parcelasPagas: 0, valorParcela: sol.valorParcela,
          status: 'ATIVA', tipo: 'BNDES', criadaEm: new Date().toISOString()
        });
        batch.update(salaRef, { aliquotaIndex: novoIndexRoleta });
        await registrarLog(`BNDES liberou crédito de R$ ${sol.valorSolicitado.toLocaleString()} p/ ${sol.jogadorNome}`, sol.valorSolicitado, [sol.jogadorId]);
      } else {
        if (sol.tipo === 'LUCRO_LICITACAO') batch.update(jogRef, { saldo: increment(sol.valor) });
        if (sol.tipo === 'AUXILIO') { batch.update(jogRef, { saldo: increment(sol.valor) }); batch.update(salaRef, { aliquotaIndex: novoIndexRoleta }); }
        if (sol.tipo === 'IR' || sol.tipo === 'FIANCA') { batch.update(jogRef, { saldo: increment(-sol.valor) }); batch.update(salaRef, { aliquotaIndex: novoIndexRoleta }); }
        if (sol.tipo === 'FIANCA') {
          batch.update(doc(db, 'partidas', salaId!, 'jogadores', sol.jogadorId), {
              preso: false // <--- Liberta o jogador
          });
        }
      }
      batch.delete(solRef);
      await batch.commit();
      toast.success("Processado com sucesso.");
    } catch (error) { toast.error("Erro ao processar."); }
  };

  const processarSalario = async (salario: any, acao: 'APROVAR' | 'REJEITAR') => {
    const salarioRef = doc(db, 'partidas', salaId!, 'salarios', salario.id);
    if (acao === 'REJEITAR') return deleteDoc(salarioRef);
    try {
      const batch = writeBatch(db);
      const jogRef = doc(db, 'partidas', salaId!, 'jogadores', salario.jogadorId);
      
      const updatesJogador: any = { saldo: increment(salario.valorLiquido) };
      if (salario.licitacoes && salario.licitacoes.length > 0) {
        updatesJogador.inventario = arrayUnion(...salario.licitacoes);
        updatesJogador.licitacoes = [];
      }
      batch.update(jogRef, updatesJogador);

      if (salario.pontosExpansaoGerados > 0) {
         batch.update(jogRef, { pontosExpansao: increment(salario.pontosExpansaoGerados) });
      }

      if (salario.dividasPagas) {
        for (const div of salario.dividasPagas) {
          const divRef = doc(db, 'partidas', salaId!, 'dividas', div.id);
          const novasPagas = div.parcelasPagas + 1;
          batch.update(divRef, { parcelasPagas: novasPagas, status: novasPagas >= div.parcelasTotal ? 'QUITADA' : 'ATIVA' });
        }
      }

      if (salario.lotesVencidosIds) {
        salario.lotesVencidosIds.forEach((id: string) => batch.update(doc(db, 'partidas', salaId!, 'tesouro', id), { resgatado: true, turnosRestantes: 0 }));
      }
      if (salario.lotesAtivosIds) {
        salario.lotesAtivosIds.forEach((id: string) => batch.update(doc(db, 'partidas', salaId!, 'tesouro', id), { turnosRestantes: increment(-1) }));
      }

      batch.delete(salarioRef);
      await batch.commit();
      await registrarLog(`Pró-Labore Pago: ${salario.jogadorNome}`, salario.valorLiquido, [salario.jogadorId]);
      toast.success("Pagamento e liquidação de títulos concluída.");
    } catch (error) { toast.error("Erro."); }
  };

  const liquidarAquisicaoHostil = async (aq: any) => {
    const tempoPassado = (Date.now() - new Date(aq.encerraEm).getTime()) > 0;
    if (!tempoPassado) return toast.error("O tempo de defesa ainda não acabou.");

    setIsProcessing(true);
    try {
      const batch = writeBatch(db);
      const atacanteRef = doc(db, 'partidas', salaId!, 'jogadores', aq.atacanteId);
      const defensorRef = doc(db, 'partidas', salaId!, 'jogadores', aq.defensorId);
      const aqRef = doc(db, 'partidas', salaId!, 'aquisicoes', aq.id);

      batch.update(defensorRef, { 
        inventario: arrayRemove(aq.propriedadeKey), 
        licitacoes: arrayRemove(aq.propriedadeKey),
        [`niveisPropriedade.${aq.propriedadeKey}`]: deleteField(),
        saldo: increment(aq.valorBloqueado) 
      });
      batch.update(atacanteRef, { inventario: arrayUnion(aq.propriedadeKey) });
      batch.update(aqRef, { status: 'SUCESSO' });
      await batch.commit();
      await registrarLog(`Aquisição Hostil SUCESSO! ${aq.atacanteNome} tomou o controle.`, aq.valorBloqueado, [aq.atacanteId, aq.defensorId]);
      toast.success("Fusão forçada concluída!");
    } catch (e) { toast.error("Erro na liquidação."); } finally { setIsProcessing(false); }
  };

  const executarTransacao = async (tipo: 'CREDITAR' | 'DEBITAR', e: React.FormEvent) => {
    e.preventDefault();
    if (!jogadorAlvo || !valorTransacao) return;
    const valorNum = Number(valorTransacao);
    const campo = moedaInjecao === 'SALDO' ? 'saldo' : 'pontosExpansao';
    
    try {
      if (jogadorAlvo === 'TODOS') {
          const batch = writeBatch(db);
          jogadores.forEach(j => {
             batch.update(doc(db, 'partidas', salaId!, 'jogadores', j.id), {
                 [campo]: tipo === 'CREDITAR' ? increment(valorNum) : increment(-valorNum)
             });
          });
          await batch.commit();
          await registrarLog(`${tipo === 'CREDITAR' ? 'Emissão' : 'Confisco'} Global (${moedaInjecao})`, valorNum, ['TODOS']);
      } else {
          // CORREÇÃO AQUI: Agora usa [campo] em vez de 'saldo' fixo
          await updateDoc(doc(db, 'partidas', salaId!, 'jogadores', jogadorAlvo), { 
            [campo]: tipo === 'CREDITAR' ? increment(valorNum) : increment(-valorNum) 
          });
          await registrarLog(`${tipo === 'CREDITAR' ? 'Emissão' : 'Confisco'} p/ Titular (${moedaInjecao})`, valorNum, [jogadorAlvo]);
      }
      toast.success('Operação concluída!'); 
      setValorTransacao('');
    } catch (error) { toast.error("Falha na transação."); }
  };

  const venderPropriedadeBanco = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Adicionamos Toasts de erro para nunca mais termos falhas silenciosas!
    if (!jogadorParaVenda) return toast.error("Selecione um comprador.");
    if (!propParaVenda) return toast.error("Selecione uma propriedade.");
    
    const propInfo = propDataTyped[propParaVenda];
    if (!propInfo) return toast.error("Erro: Propriedade não encontrada.");

    const precoAtualizado = calcularValorInflacionado(propInfo.preco, salaDados?.inflacaoAcumulada);

    if (!window.confirm(`Confirmar venda de ${propInfo.nome} por R$ ${formatBRL(precoAtualizado)}?`)) return;
    
    setIsProcessing(true);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'partidas', salaId!, 'jogadores', jogadorParaVenda), {
        inventario: arrayUnion(propParaVenda),
        saldo: increment(-precoAtualizado)
      });
      await batch.commit();
      await registrarLog(`Venda Pública: ${propInfo.nome} p/ ${jogadores.find(j => j.id === jogadorParaVenda)?.nome}`, precoAtualizado, [jogadorParaVenda]);
      
      toast.success("Venda efetuada com sucesso!"); 
      
      // Limpa os campos
      setJogadorParaVenda(''); 
      setPropParaVenda('');
    } catch (error) { 
      toast.error("Falha ao tentar transferir a propriedade."); 
    } finally { 
      setIsProcessing(false); 
    }
  };

  const confiscarPropriedadeEstado = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confiscoJogador || !confiscoPropriedade) return;
    const jog = jogadores.find(j => j.id === confiscoJogador);
    const propInfo = propDataTyped[confiscoPropriedade];
    if (!jog || !propInfo) return;

    if (!window.confirm(`Confiscar ${propInfo.nome} de ${jog.nome} sem indenização?`)) return;
    setIsProcessing(true);
    try {
      await updateDoc(doc(db, 'partidas', salaId!, 'jogadores', confiscoJogador), {
        inventario: arrayRemove(confiscoPropriedade),
        licitacoes: arrayRemove(confiscoPropriedade),
        [`niveisPropriedade.${confiscoPropriedade}`]: deleteField()
      });
      await registrarLog(`CONFISCO: Estado tomou ${propInfo.nome} de ${jog.nome}`, 0, [confiscoJogador, 'TODOS']);
      toast.success("Propriedade confiscada com sucesso.");
      setConfiscoJogador(''); setConfiscoPropriedade('');
    } catch (error) { toast.error("Erro ao confiscar."); } finally { setIsProcessing(false); }
  };

  const processarContrato = async (transf: any, acao: 'APROVAR' | 'REJEITAR') => {
    const transfRef = doc(db, 'partidas', salaId!, 'transferencias', transf.id);
    if (acao === 'REJEITAR') {
        await updateDoc(transfRef, { status: 'REJEITADA' });
        return toast.error("Contrato rejeitado.");
    }

    const propInfo = propDataTyped[transf.propriedadeKey];
    const idxRoleta = salaDados?.aliquotaIndex || 0;
    const pctTaxa = ROLETA_ALIQUOTAS[idxRoleta];
    const valorImposto = Math.floor((propInfo.preco * pctTaxa) / 100);
    const idPagador = transf.quemPagaTaxa === 'VENDEDOR' ? transf.vendedorId : transf.compradorId;
    
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'partidas', salaId!, 'jogadores', transf.vendedorId), { 
        inventario: arrayRemove(transf.propriedadeKey),
        [`niveisPropriedade.${transf.propriedadeKey}`]: deleteField()
      });
      batch.update(doc(db, 'partidas', salaId!, 'jogadores', transf.compradorId), { inventario: arrayUnion(transf.propriedadeKey) });
      if (valorImposto > 0) batch.update(doc(db, 'partidas', salaId!, 'jogadores', idPagador), { saldo: increment(-valorImposto) });
      batch.update(doc(db, 'partidas', salaId!), { aliquotaIndex: (idxRoleta + 1) % 7 });
      batch.update(transfRef, { status: 'APROVADA', valorTaxaCobrada: valorImposto });
      await batch.commit();
      await registrarLog(`Transf. de ${propInfo.nome} (${transf.vendedorNome} ➔ ${transf.compradorNome}) - ITBI: ${pctTaxa}%`, valorImposto, [transf.vendedorId, transf.compradorId]);
      toast.success(`Contrato Aprovado! ITBI de ${pctTaxa}% recolhido.`);
    } catch (error) { toast.error("Erro no Cartório."); }
  };

  const iniciarPregao = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const tempoMs = Number(leilaoTempo) * 1000;
      await setDoc(doc(db, 'partidas', salaId!, 'leilao', 'atual'), {
        ativo: true, propriedadeKey: leilaoProp, lanceAtual: Number(leilaoLanceInicial),
        maiorLicitanteId: null, maiorLicitanteNome: null, historico: [], encerraEm: new Date(Date.now() + tempoMs).toISOString()
      });
      toast.success("Pregão iniciado!");
      setLeilaoProp(''); setLeilaoLanceInicial('');
    } catch (error) { toast.error("Erro."); }
  };

  const baterMartelo = async () => {
    if (!leilao.maiorLicitanteId) {
      await updateDoc(doc(db, 'partidas', salaId!, 'leilao', 'atual'), { ativo: false });
      return toast.error("Encerrado sem lances.");
    }
    const batch = writeBatch(db);
    batch.update(doc(db, 'partidas', salaId!, 'jogadores', leilao.maiorLicitanteId), { 
      inventario: arrayUnion(leilao.propriedadeKey), saldo: increment(-leilao.lanceAtual) 
    });
    batch.update(doc(db, 'partidas', salaId!, 'leilao', 'atual'), { ativo: false });
    await batch.commit();
    toast.success(`Arrematado por ${leilao.maiorLicitanteNome}!`);
  };

  const cancelarDividaSerasa = async (id: string) => {
    if (window.confirm("Isso apagará o título de dívida. Confirma?")) {
      await deleteDoc(doc(db, 'partidas', salaId!, 'dividas', id));
      await registrarLog(`O Estado anulou um contrato de dívida`, 0, ['TODOS']);
      toast.success("Dívida anulada.");
    }
  };

  const toggleTravaFundo = async () => {
    await updateDoc(doc(db, 'partidas', salaId!), { poupancaTrancada: !salaDados?.poupancaTrancada });
  };

  const aplicarTaxaSelic = async (e: React.FormEvent) => {
    e.preventDefault();
    const taxa = Number(taxaSelic);
    if (!taxa) return;

    setIsProcessing(true);
    try {
      const batch = writeBatch(db);
      
      // 1. Rendimento do Fundo DI dos jogadores (Lógica existente)
      jogadores.forEach(jog => {
        if (jog.poupanca && jog.poupanca > 0) {
          const rendimento = Math.floor(jog.poupanca * (taxa / 100));
          batch.update(doc(db, 'partidas', salaId!, 'jogadores', jog.id), {
            poupanca: increment(rendimento)
          });
        }
      });

      // 2. ATUALIZAÇÃO DA INFLAÇÃO ACUMULADA (Lógica Nova)
      const novoIndice = (salaDados?.inflacaoAcumulada || 1.0) * (1 + (taxa / 100));
      
      batch.update(doc(db, 'partidas', salaId!), {
        inflacaoAcumulada: novoIndice
      });

      await batch.commit();
      await registrarLog(`SELIC/INFLAÇÃO: Ajuste de ${taxa}% aplicado ao mercado.`, 0, ['TODOS']);
      toast.success("Economia atualizada!");
      setTaxaSelic('');
    } catch (e) { toast.error("Erro ao aplicar taxa."); } finally { setIsProcessing(false); }
  };

  // --- LÓGICA DO IMPOSTO SOBRE GRANDES FORTUNAS (IGF) ---
  const [igfAlvo, setIgfAlvo] = useState('');
  const [igfTaxa, setIgfTaxa] = useState('5');
  const [igfBase, setIgfBase] = useState<'PATRIMONIO' | 'SALDO'>('PATRIMONIO');

  const aplicarIGF = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!igfAlvo || !igfTaxa) return;
    const taxa = Number(igfTaxa);
    if (taxa <= 0 || taxa > 100) return toast.error("Taxa inválida.");
    
    if (!window.confirm(`Aplicar ${taxa}% de IGF sobre o ${igfBase === 'PATRIMONIO' ? 'Patrimônio Total' : 'Saldo Corrente'}?`)) return;

    setIsProcessing(true);
    try {
      const batch = writeBatch(db);
      const alvos = igfAlvo === 'TODOS' ? jogadores : jogadores.filter(j => j.id === igfAlvo);

      alvos.forEach(jog => {
        const baseCalc = igfBase === 'PATRIMONIO' ? calcularPatrimonio(jog) : jog.saldo;
        const valorImposto = Math.floor(Math.max(0, baseCalc) * (taxa / 100));
        
        if (valorImposto > 0) {
          const parcelas = Math.max(1, Math.ceil(valorImposto / 200000));
          const valorParcela = Math.floor(valorImposto / parcelas);

          const dividaRef = doc(collection(db, 'partidas', salaId!, 'dividas'));
          batch.set(dividaRef, {
            credorId: 'BANCO', credorNome: 'Receita Federal', devedorId: jog.id, devedorNome: jog.nome,
            valorTotal: valorImposto, parcelasTotal: parcelas, parcelasPagas: 0, valorParcela: valorParcela,
            status: 'ATIVA', tipo: 'IGF', criadaEm: new Date().toISOString()
          });
        }
      });

      await batch.commit();
      await registrarLog(`IGF de ${taxa}% (${igfBase}) aplicado p/ ${igfAlvo === 'TODOS' ? 'TODOS' : alvos[0]?.nome}`, 0, ['TODOS']);
      toast.success("Imposto lançado no sistema!");
      setIgfAlvo(''); 
    } catch(e) { toast.error("Erro no IGF."); } finally { setIsProcessing(false); }
  };

  const getCorManchete = (tipo: string) => {
    if (tipo.includes('positiv')) return 'text-emerald-400 border-emerald-900/50 bg-emerald-950/20';
    if (tipo.includes('negativ')) return 'text-red-400 border-red-900/50 bg-red-950/20';
    if (tipo === 'global' || tipo === 'governamental') return 'text-purple-400 border-purple-900/50 bg-purple-950/20';
    return 'text-amber-400 border-amber-900/50 bg-amber-950/20';
  };

  if (!salaDados) return <div className="text-white p-10 text-center uppercase tracking-widest text-xs font-bold">Acessando O Estado...</div>;

  if (salaDados.status === 'AGUARDANDO') {
    return (
      <div className="max-w-2xl mx-auto min-h-screen flex flex-col justify-center items-center p-6 text-center space-y-8">
        <div className="w-24 h-24 bg-slate-900 border border-slate-700 rounded-3xl flex items-center justify-center text-5xl shadow-[0_0_50px_rgba(16,185,129,0.2)]">🏛️</div>
        <div>
          <h1 className="text-3xl font-black text-white uppercase tracking-tight mb-2">Sala de Espera</h1>
          <p className="text-slate-400 font-bold uppercase tracking-widest text-xs">Passe este código para os jogadores: <span className="text-emerald-400 text-lg font-black ml-2 bg-emerald-950/30 px-3 py-1 rounded-lg border border-emerald-900/50">{salaId}</span></p>
        </div>
        
        <div className="w-full bg-slate-900 rounded-3xl border border-slate-800 p-6">
          <h2 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-4">Jogadores Conectados ({jogadores.length})</h2>
          <div className="flex flex-wrap justify-center gap-3">
            {jogadores.length > 0 ? jogadores.map(j => (
              <span key={j.id} className="px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm font-bold text-white uppercase shadow-lg shadow-slate-900/50 flex items-center gap-2">
                <div className="w-3 h-3 rounded-full" style={{ backgroundColor: j.cor }}></div>
                {j.nome}
              </span>
            )) : <p className="text-xs text-slate-600 uppercase font-bold py-4">Aguardando participantes...</p>}
          </div>
        </div>

        <button onClick={iniciarPartida} disabled={jogadores.length < 2 || jogadores.length > 10} className="w-full max-w-lg py-7 bg-emerald-600 disabled:bg-slate-800 disabled:text-slate-600 rounded-3xl font-black uppercase text-lg shadow-[0_0_50px_rgba(16,185,129,0.3)] hover:bg-emerald-500 transition-all">
          {jogadores.length < 2 ? 'Aguardando Mínimo de 2 Jogadores' : jogadores.length > 10 ? 'Limite de 10 Jogadores Excedido' : 'ABRIR CONTAS E INICIAR'}
        </button>
      </div>
    );
  }

  if (salaDados.status === 'FINALIZADA') {
    return (
      <div className="max-w-3xl mx-auto min-h-screen flex flex-col justify-center p-6 space-y-8">
        <header className="text-center space-y-4">
          <h1 className="text-4xl font-black text-white uppercase tracking-tight">Relatório Final do Estado</h1>
          <p className="text-slate-400 font-bold uppercase tracking-widest text-xs">A sessão de mercado foi encerrada.</p>
        </header>
        <div className="bg-slate-900 rounded-3xl border border-slate-800 p-8 shadow-2xl">
          <h2 className="text-sm font-black text-emerald-400 uppercase tracking-[0.2em] mb-8 text-center border-b border-slate-800 pb-4">Ranking de Magnatas (Patrimônio Líquido)</h2>
          <div className="space-y-4">
            {jogadoresRankeados.map((j, idx) => (
              <div key={j.id} className={`flex items-center justify-between p-4 rounded-2xl border ${idx === 0 ? 'bg-emerald-950/30 border-emerald-900/50 shadow-[0_0_30px_rgba(16,185,129,0.1)]' : 'bg-slate-950 border-slate-800'}`}>
                <div className="flex items-center gap-4">
                  <span className={`text-2xl font-black ${idx === 0 ? 'text-emerald-400' : 'text-slate-600'}`}>{idx + 1}º</span>
                  <div className="w-2 h-10 rounded-full" style={{ backgroundColor: j.cor }}></div>
                  <div>
                    <p className="font-bold text-white uppercase">{j.nome}</p>
                    <p className="text-[10px] text-slate-500 uppercase mt-1">Imóveis: {(j.inventario||[]).length} | Licitados: {(j.licitacoes||[]).length}</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-xl font-mono font-black text-emerald-400">R$ {formatBRL(calcularPatrimonio(j))}</p>
                  <p className="text-[9px] text-slate-500 uppercase mt-1 font-mono">Caixa: R$ {formatBRL(j.saldo)}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
        <button onClick={() => navigate('/')} className="w-full py-5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-black text-xs uppercase tracking-[0.2em] rounded-2xl transition-all">Voltar ao Sistema Central</button>
      </div>
    );
  }

  return (
    <div className="w-full xl:max-w-400 mx-auto min-h-screen flex flex-col gap-4 mt-2 p-4 md:p-6 lg:p-8">
      <header className="bg-slate-900 text-white p-6 rounded-3xl shadow-xl flex justify-between items-center border border-slate-800 relative overflow-hidden">
        <div className="absolute top-0 inset-x-0 h-1 bg-linear-to-r from-emerald-500 to-teal-400"></div>
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 bg-slate-950 border border-slate-800 rounded-xl flex items-center justify-center text-2xl">🏛️</div>
          <div><h1 className="text-lg sm:text-xl font-black uppercase tracking-tight text-white">Estado Central</h1><p className="text-[9px] sm:text-[10px] tracking-[0.2em] text-emerald-400 font-bold uppercase">SALA: {salaId}</p></div>
        </div>
        <div className="flex gap-2">
          <button onClick={encerrarPartida} className="px-4 py-3 bg-red-950/40 hover:bg-red-900 text-red-500 hover:text-white border border-red-900/50 rounded-xl text-[9px] sm:text-[10px] font-bold uppercase tracking-widest transition-colors hidden sm:block">Encerrar Partida</button>
          <button onClick={() => { sessionStorage.removeItem(`bank_auth_${salaId}`); navigate('/'); }} className="px-4 py-3 bg-slate-950 border border-slate-800 hover:bg-slate-800 rounded-xl text-[9px] sm:text-[10px] font-bold uppercase tracking-widest text-slate-300 transition-colors">Sair</button>
        </div>
      </header>

      {jogadores.filter(j => j.declarouVitoria).map(j => (
        <div key={j.id} className="bg-amber-50 border-2 border-amber-300 rounded-3xl p-6 shadow-md flex flex-col md:flex-row items-center justify-between gap-4 animate-in fade-in slide-in-from-top-4">
          <div className="flex items-center gap-4">
            <div className="text-4xl animate-bounce">🚨</div>
            <div>
              <h2 className="text-lg font-black text-amber-800 uppercase tracking-tight">{j.nome} DECLAROU VITÓRIA!</h2>
              <p className="text-xs font-bold text-amber-600 uppercase tracking-widest mt-1">Objetivo: {j.objetivo?.titulo}</p>
            </div>
          </div>
          <div className="flex gap-2 w-full md:w-auto">
            <button onClick={() => julgarVitoria(j.id, true)} className="flex-1 md:flex-none py-3 px-6 bg-amber-500 hover:bg-amber-600 text-white font-black text-xs uppercase rounded-xl shadow-sm transition-all">Validar e Encerrar Jogo</button>
            <button onClick={() => julgarVitoria(j.id, false)} className="flex-1 md:flex-none py-3 px-6 bg-white border border-red-200 text-red-600 hover:bg-red-50 font-black text-xs uppercase rounded-xl transition-all">Rejeitar (Auditoria Falhou)</button>
          </div>
        </div>
      ))}

      <div className="flex-1 grid grid-cols-1 md:grid-cols-12 gap-4">
        <aside className="md:col-span-4 flex flex-col gap-4">
          {/* Roleta de Alíquotas Visual para o Banco */}
          <div className="flex flex-col bg-slate-900/50 p-4 rounded-3xl border border-slate-800/50 mb-4">
            <div className="flex justify-between items-center mb-3">
              <span className="text-[10px] font-black text-indigo-400 uppercase tracking-widest">Roleta de Alíquotas</span>
              <span className="text-[10px] font-mono font-bold text-white bg-indigo-600 px-2 py-0.5 rounded">
                ATUAL: {ROLETA_ALIQUOTAS[salaDados?.aliquotaIndex || 0]}%
              </span>
            </div>
            <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
              {ROLETA_ALIQUOTAS.map((aliq, i) => (
                <div key={i} className={`min-w-11.25 h-10 flex items-center justify-center rounded-xl text-xs font-black transition-all ${
                  salaDados?.aliquotaIndex === i 
                    ? 'bg-indigo-600 text-white ring-4 ring-indigo-500/30 scale-105' 
                    : 'bg-slate-950 text-slate-600 border border-slate-800'
                }`}>
                  {aliq}%
                </div>
              ))}
            </div>
          </div>

          <div className="bg-slate-900 p-5 rounded-3xl border border-slate-800 flex-1 flex flex-col">
             <h2 className="text-sm font-bold text-slate-400 uppercase tracking-widest mb-4">🏆 Ranking de Patrimônio</h2>
             <div className="space-y-3 flex-1 overflow-y-auto pr-2 scrollbar-hide max-h-[40vh]">
               {jogadoresRankeados.map((jog, index) => (
                <div key={jog.id} className="flex justify-between items-center p-4 bg-slate-950 rounded-2xl border border-slate-800">
                  
                  {/* ESQUERDA: Posição, Cor, Nome e Metas */}
                  <div className="flex items-center gap-3 overflow-hidden">
                    <span className="text-xs font-black text-slate-500 w-4">#{index + 1}</span>
                    <div className="w-2 h-10 rounded-full shrink-0" style={{ backgroundColor: jog.cor }}></div>
                    <div>
                      <p className="font-bold uppercase text-xs sm:text-sm text-white truncate pr-2">{jog.nome}</p>
                      <div className="flex gap-1 mt-1">
                        {[0,1,2,3].map(i => (
                           <div key={i} className={`w-2 h-2 rounded-full ${jog.tarefasConcluidas?.[i] ? 'bg-blue-500 shadow-[0_0_5px_#3B82F6]' : 'bg-slate-800'}`}></div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* DIREITA: Valores Financeiros */}
                  <div className="text-right shrink-0">
                    <p className="text-emerald-400 font-mono font-black text-xs sm:text-sm mb-0.5">R$ {formatBRL(calcularPatrimonio(jog))}</p>
                    <p className="text-[9px] sm:text-[10px] text-slate-400 uppercase font-mono tracking-widest">C/C: R$ {formatBRL(jog.saldo)}</p>
                    <p className="text-[9px] sm:text-[10px] text-blue-400 uppercase font-mono tracking-widest">Fundo: R$ {formatBRL(jog.poupanca || 0)}</p>
                  </div>
                  
                </div>
              ))}
             </div>
             <div className="mt-4 pt-4 border-t border-slate-800">
                <h2 className="text-sm font-bold text-rose-400 uppercase tracking-widest mb-4">Serasa: Boletos Ativos</h2>
                {dividasAtivas.length > 0 ? (
                  <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                    {dividasAtivas.map(d => (
                      <div key={d.id} className="bg-slate-950 p-3 rounded-xl border border-slate-800 flex justify-between items-center">
                        <div className="overflow-hidden pr-2">
                          <p className="text-white font-bold text-xs truncate">{d.devedorNome}</p>
                          <p className="text-[10px] text-slate-500 truncate">p/ {d.credorNome}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono text-emerald-400 text-xs font-bold">R$ {formatBRL(d.valorParcela)}/m</p>
                          <button onClick={() => cancelarDividaSerasa(d.id)} className="text-[10px] text-rose-500 hover:text-rose-400 underline mt-1 font-bold">Anular</button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : <p className="text-xs text-slate-500 uppercase text-center py-4">Sem Dívidas</p>}
             </div>
          </div>
        </aside>

        <main className="md:col-span-8 flex flex-col gap-4">
          <div className="flex flex-wrap bg-slate-900 rounded-2xl p-1 border border-slate-800">
             <button onClick={() => setAbaInterna('CAIXA')} className={`flex-1 py-3 px-2 rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all ${abaInterna === 'CAIXA' ? 'bg-slate-800 text-emerald-400 shadow-lg' : 'text-slate-500'}`}>Tesouro & Requerimentos</button>
             <button onClick={() => setAbaInterna('CARTORIO')} className={`flex-1 py-3 px-2 rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all ${abaInterna === 'CARTORIO' ? 'bg-slate-800 text-emerald-400 shadow-lg' : 'text-slate-500'}`}>Mercado & PvP</button>
             <button onClick={() => setAbaInterna('JORNAL')} className={`flex-1 py-3 px-2 rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all ${abaInterna === 'JORNAL' ? 'bg-amber-900/40 text-amber-400 shadow-lg' : 'text-slate-500'}`}>Mídia & Notícias</button>             
          </div>

          {/* ALERTA DE INADIMPLÊNCIA (Aparece apenas se alguém estiver no vermelho) */}
          {inadimplentes.length > 0 && (
            <div className="bg-rose-950/30 border border-rose-500/50 p-5 rounded-3xl mb-6 shadow-[0_0_30px_rgba(225,29,72,0.1)] animate-in fade-in slide-in-from-top-4">
              <h3 className="text-rose-500 font-black text-xs uppercase tracking-widest flex items-center gap-2 mb-4">
                <span className="text-xl animate-pulse">🚨</span> Alerta de Inadimplência
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {inadimplentes.map(j => (
                  <div key={j.id} className="bg-slate-950 p-3 rounded-xl border border-rose-900/50 flex justify-between items-center">
                    <span className="font-bold text-white uppercase text-xs">{j.nome}</span>
                    <span className="font-mono font-black text-rose-500">R$ {formatBRL(j.saldo)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SECÇÃO UNIFICADA: BUROCRACIA FEDERAL (Salários, BNDES e Validação de Contratos) */}
          {(solicitacoesEstado.length > 0 || salariosPendentes.length > 0 || transferenciasPendentes.length > 0) && (
            <section className="bg-emerald-950/30 p-6 rounded-3xl shadow-lg border border-emerald-900/50 mb-4">
              <h2 className="text-xs font-bold text-emerald-500 uppercase tracking-widest mb-5 flex justify-between">
                <span>⚖️ Central de Burocracia</span>
                <span className="text-[9px] bg-emerald-900/50 text-emerald-300 px-2 py-1 rounded">ITBI ATUAL: {ROLETA_ALIQUOTAS[salaDados?.aliquotaIndex || 0]}%</span>
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Solicitacoes */}
                {solicitacoesEstado.map(sol => (
                  <div key={sol.id} className="border bg-slate-950 border-emerald-900/50 rounded-2xl p-4 flex flex-col justify-between shadow-lg">
                    <div>
                      <h4 className="text-sm font-bold text-white uppercase">{sol.jogadorNome}</h4>
                      <p className="text-[10px] text-emerald-500 mt-1 uppercase tracking-widest font-bold">{sol.tipo}</p>
                      <p className="text-xl font-mono font-black text-emerald-400 mt-2 border-b border-slate-800 pb-2">R$ {(sol.valor || sol.valorSolicitado || 0).toLocaleString('pt-BR')}</p>
                      {sol.tipo === 'BNDES' && <p className="text-[9px] text-indigo-300 mt-2">Juros: {sol.jurosTotal}% | Parcela: R$ {(sol.valorParcela).toLocaleString('pt-BR')}</p>}
                    </div>
                    <div className="flex gap-2 mt-3">
                      <button onClick={() => processarSolicitacaoEstado(sol, 'APROVAR')} className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white py-3 rounded-lg text-[10px] font-bold uppercase">Aprovar</button>
                      <button onClick={() => processarSolicitacaoEstado(sol, 'REJEITAR')} className="px-4 bg-slate-800 text-slate-400 rounded-lg font-bold">✕</button>
                    </div>
                  </div>
                ))}
                {/* Salarios */}
                {salariosPendentes.map(sal => (
                  <div key={sal.id} className="bg-slate-950 border border-emerald-900/50 rounded-2xl p-4 flex flex-col justify-between shadow-lg">
                    <div>
                      <h4 className="text-sm font-bold text-white uppercase">{sal.jogadorNome}</h4>
                      <p className="text-[10px] text-slate-400 mt-1 uppercase tracking-widest">Pró-Labore</p>
                      <p className="text-xl font-mono font-black text-emerald-400 mt-2 border-b border-slate-800 pb-2">R$ {sal.valorLiquido.toLocaleString('pt-BR')}</p>
                      {sal.deducoesEstado > 0 && <p className="text-[9px] text-rose-400 mt-2 font-bold">- R$ {sal.deducoesEstado.toLocaleString('pt-BR')} (Dívidas Estatais)</p>}
                    </div>
                    <div className="flex gap-2 mt-3">
                      <button onClick={() => processarSalario(sal, 'APROVAR')} className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white py-3 rounded-lg text-[10px] font-bold uppercase tracking-widest\">Pagar & Debitar</button>
                      
                      <button onClick={() => processarSalario(sal, 'REJEITAR')} className="px-4 bg-slate-800 text-slate-400 hover:text-rose-500 rounded-lg font-bold transition-colors\">✕</button>
                    </div>
                  </div>
                ))}
                {/* Contratos de Transferência (ITBI) */}
                {transferenciasPendentes.map(t => {
                   const propInfo = (propriedadesData as any)[t.propriedadeKey];
                   return (
                     <div key={t.id} className="bg-slate-950 border border-indigo-900/50 rounded-2xl p-4 flex flex-col justify-between shadow-lg">
                       <div>
                         <h4 className="text-sm font-bold text-indigo-400 uppercase">Transferência Privada</h4>
                         <p className="text-[10px] font-bold text-white uppercase mt-1 truncate">{propInfo?.nome}</p>
                         <p className="text-[9px] text-slate-400 mt-2">De <span className="text-rose-400">{t.vendedorNome}</span> para <span className="text-emerald-400">{t.compradorNome}</span></p>
                       </div>
                       <div className="flex gap-2 mt-3">
                         <button onClick={() => processarContrato(t, 'APROVAR')} className="flex-1 bg-indigo-600 text-white py-3 rounded-lg text-[9px] font-bold uppercase">Aprovar & ITBI</button>
                         <button onClick={() => processarContrato(t, 'REJEITAR')} className="px-4 bg-slate-800 text-slate-400 rounded-lg font-bold">✕</button>
                       </div>
                     </div>
                   )
                })}
              </div>
            </section>
          )}

          {abaInterna === 'CAIXA' && (
            <div className="space-y-4">
              
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                
                {/* 1. Injeção Direta (Moeda) */}
                <section className="bg-slate-900 p-6 rounded-3xl shadow-lg border border-slate-800">
                  <h2 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4">Injeção Direta (Moeda)</h2>
                  <form className="space-y-2">
                    <select value={jogadorAlvo} onChange={(e) => setJogadorAlvo(e.target.value)} className="w-full p-3 bg-slate-950 text-white border border-slate-800 rounded-xl font-bold text-xs outline-none">
                        <option value="">Titular...</option>
                        <option value="TODOS">👥 TODOS OS JOGADORES</option>
                        {jogadores.map(j => <option key={j.id} value={j.id}>{j.nome}</option>)}
                    </select>
                    <input type="number" value={valorTransacao} onChange={(e) => setValorTransacao(e.target.value)} placeholder="Valor" className="w-full p-3 bg-slate-950 text-white border border-slate-800 rounded-xl font-mono outline-none" />
                    <select value={moedaInjecao} onChange={e => setMoedaInjecao(e.target.value as any)} className="w-full p-3 bg-slate-950 text-white border border-slate-800 rounded-xl font-bold text-xs mt-2 outline-none">
                      <option value="SALDO">Dinheiro (R$)</option>
                      <option value="PONTOS">Pontos de Expansão (✨)</option>
                    </select>
                    <div className="grid grid-cols-2 gap-2 pt-2">
                      <button onClick={(e) => executarTransacao('DEBITAR', e)} className="bg-red-950/40 text-red-500 py-3 rounded-xl text-[10px] font-bold uppercase hover:bg-red-900/60 transition-colors">Confiscar</button>
                      <button onClick={(e) => executarTransacao('CREDITAR', e)} className="bg-emerald-600 text-white py-3 rounded-xl text-[10px] font-bold uppercase hover:bg-emerald-500 transition-colors">Injetar</button>
                    </div>
                  </form>
                </section>

                {/* 2. Fundo DI */}
                <section className="bg-slate-900 p-6 rounded-3xl shadow-lg border border-slate-800 flex flex-col justify-between">
                  <div>
                    <h2 className="text-xs font-bold text-blue-400 uppercase tracking-widest flex items-center gap-2 mb-4"><span>🏦</span> Fundo DI</h2>
                    <p className={`inline-block mb-4 px-3 py-1 rounded-lg text-[9px] font-bold uppercase tracking-widest ${salaDados?.poupancaTrancada ? 'bg-red-950/50 text-red-400' : 'bg-blue-950/50 text-blue-400'}`}>{salaDados?.poupancaTrancada ? '🔒 Congelado' : '🔓 Livre'}</p>
                  </div>
                  {/* Indicador de Inflação Real-Time */}
                  <div className="bg-slate-950/50 p-4 rounded-2xl border border-slate-800 mb-4">
                    <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1">Poder de Compra Atual</p>
                    <div className="flex items-end gap-2">
                      <span className="text-2xl font-black text-white">
                        {((salaDados?.inflacaoAcumulada || 1) * 100).toFixed(1)}%
                      </span>
                      <span className={`text-[10px] font-bold pb-1 ${
                        (salaDados?.inflacaoAcumulada || 1) >= 1 ? 'text-rose-500' : 'text-emerald-500'
                      }`}>
                        ({(salaDados?.inflacaoAcumulada || 1) >= 1 ? '+' : ''}{(((salaDados?.inflacaoAcumulada || 1) - 1) * 100).toFixed(1)}%)
                      </span>
                    </div>
                  </div>
                  <div className="space-y-4 pt-2">
                    <button onClick={toggleTravaFundo} className={`w-full py-3 rounded-xl font-black text-xs uppercase tracking-widest transition-all border ${salaDados?.poupancaTrancada ? 'bg-slate-800 text-slate-300 border-slate-700' : 'bg-red-900/20 text-red-500 border-red-900/50 hover:bg-red-900/40'}`}>{salaDados?.poupancaTrancada ? 'Liberar Liquidez' : 'Congelar Resgates'}</button>
                    <form onSubmit={aplicarTaxaSelic} className="space-y-2">
                      <label className="text-[10px] font-bold text-slate-500 uppercase px-1">Aplicar Taxa Selic (%)</label>
                      <div className="grid grid-cols-2 gap-2 pt-2">
                        <input type="number" value={taxaSelic} onChange={(e) => setTaxaSelic(e.target.value)} disabled={!salaDados?.poupancaTrancada || isProcessing} placeholder="Ex: 10" required className="flex-1 p-3 bg-slate-950 text-white rounded-xl font-mono font-bold border border-slate-800 outline-none" />
                        <button type="submit" disabled={!salaDados?.poupancaTrancada || isProcessing} className="bg-blue-600 hover:bg-blue-500 text-white py-3 rounded-xl font-black text-xs uppercase tracking-widest transition-colors">Executar</button>
                      </div>
                    </form>
                  </div>
                </section>

                {/* 3. Auditoria (IGF) */}
                <section className="h-fit bg-rose-950/20 p-6 rounded-3xl shadow-lg border border-rose-900/50">
                  <h2 className="text-xs font-black text-rose-500 uppercase tracking-widest mb-4 flex items-center gap-2"><span>⚖️</span> Auditoria Fiscal</h2>
                  <form onSubmit={aplicarIGF} className="space-y-2">
                    <select value={igfAlvo} onChange={(e) => setIgfAlvo(e.target.value)} required className="w-full p-3 bg-slate-950 text-white border border-rose-900/50 rounded-xl font-bold text-xs outline-none">
                      <option value="">Aplicar multa em...</option>
                      <option value="TODOS">👥 TODOS OS JOGADORES</option>
                      {jogadores.map(j => <option key={j.id} value={j.id}>👤 {j.nome}</option>)}
                    </select>
                    
                    <select value={igfBase} onChange={e => setIgfBase(e.target.value as any)} className="w-full p-3 bg-slate-950 text-white border border-rose-900/50 rounded-xl font-bold text-xs outline-none">
                      <option value="PATRIMONIO">Sobre o Patrimônio Total</option>
                      <option value="SALDO">Sobre o Saldo em Conta</option>
                    </select>

                    <div className="grid grid-cols-2 gap-2 pt-2">
                      <div>
                        <label className="text-[9px] font-bold text-rose-500 uppercase px-1">Aliquota (%)</label>
                        {/* ADICIONADO: Input de taxa */}
                        <input type="number" value={igfTaxa} onChange={(e) => setIgfTaxa(e.target.value)} required placeholder="Ex: 5" className="w-full p-3 bg-slate-950 text-white border border-rose-900/50 rounded-xl font-mono text-sm outline-none" />
                      </div>
                      <div className="flex items-end">
                        {/* ADICIONADO: Botão de envio */}
                        <button type="submit" disabled={isProcessing} className="w-full bg-rose-700 hover:bg-rose-600 text-white py-3 rounded-xl text-[10px] font-black uppercase shadow-lg transition-all">Tributar</button>
                      </div>
                    </div>
                  </form>
                </section>

              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                
                {/* 1. Emissão de Títulos (1 coluna) */}
                <section className="lg:col-span-1 bg-slate-900 p-6 rounded-3xl shadow-lg border border-slate-800">
                  <h2 className="text-xs font-bold text-emerald-400 uppercase tracking-widest mb-4 flex items-center gap-2"><span>📈</span> Emissão de Títulos</h2>
                  <form onSubmit={emitirTesouroPersonalizado} className="space-y-3">
                    <div>
                      <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Nome do Lote / Tema (Opcional)</label>
                      <input type="text" value={tesouroNome} onChange={e => setTesouroNome(e.target.value)} placeholder="Ex: Títulos do Petróleo..." className="w-full p-3 bg-slate-950 text-white rounded-xl font-bold text-xs border border-slate-800 outline-none" />
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div><label className="text-[9px] font-bold text-slate-500 uppercase px-1">Valor</label><input type="number" value={tesouroValor} onChange={e => setTesouroValor(e.target.value)} required className="w-full p-3 bg-slate-950 text-white rounded-xl font-mono text-xs border border-slate-800 outline-none" /></div>
                      <div><label className="text-[9px] font-bold text-slate-500 uppercase px-1">Prazo</label><input type="number" value={tesouroPrazo} onChange={e => setTesouroPrazo(e.target.value)} required className="w-full p-3 bg-slate-950 text-white rounded-xl font-mono text-xs border border-slate-800 outline-none" /></div>
                      <div><label className="text-[9px] font-bold text-slate-500 uppercase px-1">Cotas</label><input type="number" value={tesouroQuantidade} onChange={e => setTesouroQuantidade(e.target.value)} required className="w-full p-3 bg-slate-950 text-white rounded-xl font-mono text-xs border border-slate-800 outline-none" /></div>
                    </div>
                    <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Tipo de Título</label>
                        <select value={tesouroTipo} onChange={e => setTesouroTipo(e.target.value as any)} className="w-full p-3 bg-slate-950 text-white rounded-xl font-bold text-xs border border-slate-800 outline-none">
                            <option value="PREFIXADO">Pré-Fixado (Trava na Selic de Hoje)</option>
                            <option value="POSFIXADO">Pós-Fixado (Flutua com a Selic Futura)</option>
                        </select>
                    </div>
                    <button type="submit" disabled={isProcessing} className="w-full py-4 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-black text-[10px] uppercase tracking-widest shadow-lg transition-all mt-2">Emitir para o Mercado</button>
                  </form>
                  {tesouroLotes.length > 0 && (
                    <div className="mt-4 space-y-2">
                      <p className="text-[9px] text-slate-500 uppercase tracking-widest">Lotes Ativos no Mercado:</p>
                      {tesouroLotes.map(t => (
                        <div key={t.id} className="bg-slate-950 p-3 rounded-xl border border-slate-800 flex justify-between items-center text-[10px]"><span className="text-emerald-400 font-bold truncate max-w-37.5">{t.nome} (Cotas: {t.quantidadeDisponivel ?? '∞'})</span><button onClick={() => encerrarTesouro(t.id)} className="text-red-400 hover:text-red-300 font-bold underline">Recolher</button></div>
                      ))}
                    </div>
                  )}
                </section>

                {/* 2. Livro Caixa do Estado (2 colunas) */}
                <section className="lg:col-span-2 bg-slate-900 p-6 rounded-3xl shadow-lg border border-slate-800">
                  <h2 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4 flex items-center justify-between">
                    Livro Caixa do Estado <span className="text-[9px] bg-slate-800 px-2 py-1 rounded text-slate-500">Últimas 20 (Ao Vivo)</span>
                  </h2>
                  {transacoesGlobais.length > 0 ? (
                    <div className="space-y-2 max-h-60 overflow-y-auto pr-2">
                      {transacoesGlobais.map(t => (
                        <div key={t.id} className="bg-slate-950 p-3 rounded-xl border border-slate-800 flex justify-between items-center">
                          <div><p className="text-[10px] font-bold text-white uppercase">{t.descricao}</p><p className="text-[8px] text-slate-500">{new Date(t.criadaEm).toLocaleTimeString()}</p></div>
                          <span className="text-xs font-mono font-bold text-emerald-400">{t.valor > 0 ? `R$ ${formatBRL(t.valor)}` : '-'}</span>
                        </div>
                      ))}
                    </div>
                  ) : <p className="text-[10px] text-slate-500 uppercase text-center py-6">Nenhuma transação</p>}
                </section>

              </div>
              
            </div>
          )}

          {abaInterna === 'CARTORIO' && (
            <div className="space-y-4">
              
              {/* 3. Propriedades Retidas no Estado (Com Rendimento na Direita) */}
              {jogadores.flatMap(j => (j.licitacoes || []).map(propKey => ({ propKey, jogador: j }))).length > 0 && (
                <section className="bg-amber-950/20 p-6 rounded-3xl border border-amber-900/50 shadow-lg">
                  <h2 className="text-xs font-bold text-amber-500 uppercase tracking-widest mb-4 flex gap-2"><span>📜</span> Propriedades em Licitação</h2>
                  <div className="space-y-3">
                    {jogadores.flatMap(j => (j.licitacoes || []).map(propKey => ({ propKey, jogador: j }))).map((item, i) => {
                      const propInfo = propDataTyped[item.propKey];
                      
                      // CÁLCULOS (Valor e Rendimento com inflação)
                      const precoInflacionado = calcularValorInflacionado(propInfo.preco, salaDados?.inflacaoAcumulada);
                      const rendimentoBase = propInfo.producao || propInfo.aluguel_base || propInfo.aluguel || 0;
                      const rendimentoInflacionado = calcularValorInflacionado(rendimentoBase, salaDados?.inflacaoAcumulada);

                      return (
                        <div key={i} className="bg-slate-950 p-4 rounded-xl border border-amber-900/30 flex justify-between items-center group">
                          
                          {/* ESQUERDA: Titular, Nome e Valor da Propriedade */}
                          <div>
                            <p className="text-[10px] text-slate-400 uppercase">Titular: <span className="text-white font-bold">{item.jogador.nome}</span></p>
                            <h3 className="font-black text-amber-400">{propInfo.nome}</h3>
                            <p className="text-[10px] font-mono text-slate-500 uppercase mt-1">Valor: R$ {formatBRL(precoInflacionado)}</p>
                          </div>
                          
                          {/* DIREITA: Rendimento e Botão de Devolver */}
                          <div className="flex items-center gap-4">
                            <div className="text-right">
                              <p className="text-[8px] text-amber-500/70 uppercase font-bold tracking-widest mb-0.5">Rende</p>
                              <p className="font-mono text-emerald-400 font-black text-xs">+ R$ {formatBRL(rendimentoInflacionado)}</p>
                            </div>
                            
                            {/* Botão de X para cancelar/devolver */}
                            <button 
                              onClick={async () => {
                                if(!window.confirm(`Devolver ${propInfo.nome} ao inventário de ${item.jogador.nome}?`)) return;
                                const batch = writeBatch(db);
                                batch.update(doc(db, 'partidas', salaId!, 'jogadores', item.jogador.id), {
                                  licitacoes: arrayRemove(item.propKey),
                                  inventario: arrayUnion(item.propKey)
                                });
                                await batch.commit();
                                await registrarLog(`O Estado devolveu a propriedade ${propInfo.nome} para ${item.jogador.nome}`, 0, [item.jogador.id]);
                                toast.success("Devolvido ao titular!");
                              }}
                              title="Encerrar Licitação e Devolver"
                              className="w-8 h-8 flex items-center justify-center bg-slate-900 hover:bg-rose-950 text-slate-500 hover:text-rose-500 rounded-lg border border-slate-800 hover:border-rose-900/50 transition-all font-black text-sm"
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </section>
              )}

              {aquisicoesHostis.length > 0 && (
                <section className="bg-rose-950/20 p-6 rounded-3xl border border-rose-900/50 shadow-lg">
                  <h2 className="text-xs font-black text-rose-500 uppercase tracking-widest mb-4 animate-pulse">⚠️ Fusões e Aquisições Hostis</h2>
                  <div className="space-y-3">
                    {aquisicoesHostis.map(aq => {
                      const tempoFaltando = Math.max(0, Math.floor((new Date(aq.encerraEm).getTime() - Date.now()) / 1000));
                      return (
                        <div key={aq.id} className="bg-slate-950 p-4 rounded-2xl border border-rose-900/30 flex justify-between items-center">
                          <div>
                            <p className="text-[10px] font-bold text-slate-400 uppercase">Ataque de <span className="text-white">{aq.atacanteNome}</span> a <span className="text-white">{aq.defensorNome}</span></p>
                            <h3 className="text-lg font-black text-rose-400 uppercase">{(propriedadesData as any)[aq.propriedadeKey]?.nome}</h3>
                          </div>
                          <div className="flex gap-2 text-right">
                            {tempoFaltando > 0 ? (
                               <span className="text-rose-500 font-mono font-black text-xl px-3 py-1 rounded bg-rose-950">⏱️ {tempoFaltando}s</span>
                            ) : (
                               <button onClick={() => liquidarAquisicaoHostil(aq)} disabled={isProcessing} className="bg-rose-600 hover:bg-rose-500 text-white px-4 py-2 rounded-xl text-[10px] font-black uppercase">Liquidar Force</button>
                            )}
                            <button onClick={async () => {
                               const batch = writeBatch(db);
                               batch.update(doc(db, 'partidas', salaId!, 'jogadores', aq.atacanteId), { saldo: increment(aq.valorBloqueado) });
                               batch.delete(doc(db, 'partidas', salaId!, 'aquisicoes', aq.id));
                               await batch.commit(); toast.success("Cancelado!");
                            }} className="bg-slate-800 text-slate-400 hover:text-white px-4 py-2 rounded-xl text-[10px] font-black uppercase">Cancelar</button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </section>
              )}

              <section className={`p-6 rounded-3xl border shadow-lg ${leilao ? 'bg-indigo-950/20 border-indigo-900/50 ring-2 ring-indigo-500/30' : 'bg-slate-900 border-slate-800'}`}>
                <div className="flex items-center justify-between mb-5">
                  <h2 className="text-xs font-bold uppercase tracking-widest text-indigo-400"><span className="text-lg">⚖️</span> Pregão Eletrônico</h2>
                  {leilao && <span className="bg-indigo-600 text-white px-3 py-1 rounded text-[10px] font-black uppercase animate-pulse">⏱️ {tempoLeilao}s</span>}
                </div>
                {!leilao ? (
                  <form onSubmit={iniciarPregao} className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                    <div className="space-y-2 sm:col-span-3">
                      <select value={leilaoProp} onChange={e => setLeilaoProp(e.target.value)} required className="w-full p-4 bg-slate-950 text-white border border-slate-800 rounded-xl font-bold text-sm outline-none">
                        <option value="">Selecionar Ativo...</option>
                        {Object.entries(propDataTyped).map(([key, prop]: [string, any]) => {
                            const jaTemDono = jogadores.some(j => (j.inventario||[]).includes(key) || (j.licitacoes||[]).includes(key));
                            return !jaTemDono && <option key={key} value={key}>{prop.nome}</option>;
                        })}
                      </select>
                    </div>
                    <div className="space-y-2"><label className="text-[9px] font-bold text-slate-500 uppercase px-1">Lance (R$)</label><input type="number" value={leilaoLanceInicial} onChange={e => setLeilaoLanceInicial(e.target.value)} required className="w-full p-3 bg-slate-950 text-white border border-slate-800 rounded-xl font-mono text-sm" /></div>
                    <div className="space-y-2"><label className="text-[9px] font-bold text-slate-500 uppercase px-1">Tempo (s)</label><input type="number" value={leilaoTempo} onChange={e => setLeilaoTempo(e.target.value)} required className="w-full p-3 bg-slate-950 text-white border border-slate-800 rounded-xl font-mono text-sm" /></div>
                    <button type="submit" className="w-full bg-indigo-600 hover:bg-indigo-500 text-white py-3 rounded-xl font-black text-[10px] uppercase">Abrir Pregão</button>
                  </form>
                ) : (
                  <div className="flex items-center gap-6">
                    <div className="flex-1 text-center">
                      <h3 className="text-xl font-black text-white uppercase">{(propriedadesData as any)[leilao.propriedadeKey]?.nome}</h3>
                      <p className="text-3xl font-mono font-black text-indigo-400 mt-2">R$ {(leilao.lanceAtual).toLocaleString('pt-BR')}</p>
                      <p className="text-xs font-bold text-slate-300 mt-1">Líder: {leilao.maiorLicitanteNome || 'Nenhum lance'}</p>
                    </div>
                    <button onClick={baterMartelo} className="py-4 px-6 bg-red-600 hover:bg-red-500 text-white font-black text-xs uppercase rounded-xl shadow-lg">🔨 Bater Martelo</button>
                  </div>
                )}
              </section>
              
              <section className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-lg mt-4">
                <h2 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4">Emissão Direta (Venda)</h2>
                <form onSubmit={venderPropriedadeBanco} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-[10px] font-bold text-slate-500 uppercase px-1">Comprador</label>
                      <select value={jogadorParaVenda} onChange={e => setJogadorParaVenda(e.target.value)} required className="w-full p-4 bg-slate-950 text-white border border-slate-800 rounded-xl font-bold text-sm outline-none">
                        <option value="">Selecionar...</option>
                        {jogadores.map(j => <option key={j.id} value={j.id}>{j.nome}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-500 uppercase px-1">Propriedade Livre</label>
                      <select value={propParaVenda} onChange={e => setPropParaVenda(e.target.value)} required className="w-full p-4 bg-slate-950 text-white border border-slate-800 rounded-xl font-bold text-sm outline-none">
                        <option value="">Selecionar Ativo...</option>
                        {Object.entries(propDataTyped)
                          .filter(([key]) => !jogadores.some(j => (j.inventario||[]).includes(key) || (j.licitacoes||[]).includes(key)))
                          .map(([key, prop]) => {
                             const precoAtual = calcularValorInflacionado(prop.preco, salaDados?.inflacaoAcumulada);
                             return <option key={key} value={key}>{prop.nome} (Atual: R$ {formatBRL(precoAtual)})</option>;
                          })
                        }
                      </select>
                    </div>
                  </div>
                  <button type="submit" disabled={isProcessing} className="w-full bg-emerald-600 hover:bg-emerald-500 text-white py-4 rounded-xl font-black text-[10px] uppercase tracking-widest shadow-lg transition-all mt-2">Transferir Propriedade e Debitar</button>
                </form>
              </section>

              <section className="bg-rose-950/10 p-6 rounded-3xl border border-rose-900/50 mt-4 shadow-lg">
                <h2 className="text-xs font-bold text-rose-500 uppercase tracking-widest mb-5 flex items-center gap-2"><span>🚨</span> Confisco Estatal</h2>
                <form onSubmit={confiscarPropriedadeEstado} className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                  <div className="space-y-2">
                    <label className="text-[10px] font-bold text-slate-500 uppercase px-1">Jogador Alvo</label>
                    <select value={confiscoJogador} onChange={e => { setConfiscoJogador(e.target.value); setConfiscoPropriedade(''); }} required className="w-full p-4 bg-slate-950 text-white border border-rose-900/50 rounded-xl font-bold text-sm outline-none">
                      <option value="">Selecionar...</option>
                      {jogadores.map(j => <option key={j.id} value={j.id}>{j.nome}</option>)}
                    </select>
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-bold text-slate-500 uppercase px-1">Propriedade para Confiscar</label>
                    <select value={confiscoPropriedade} onChange={e => setConfiscoPropriedade(e.target.value)} required disabled={!confiscoJogador} className="w-full p-4 bg-slate-950 text-white border border-rose-900/50 rounded-xl font-bold text-sm outline-none disabled:opacity-50">
                      <option value="">Selecionar Ativo...</option>
                      {jogadores.find(j => j.id === confiscoJogador)?.inventario?.map((key: string) => (
                        <option key={key} value={key}>{propDataTyped[key]?.nome}</option>
                      ))}
                    </select>
                  </div>
                  <button type="submit" disabled={isProcessing || !confiscoPropriedade} className="sm:col-span-2 w-full bg-rose-700 hover:bg-rose-600 text-white py-3 rounded-xl font-black text-[10px] uppercase tracking-widest transition-all">Executar Confisco Imediato</button>
                </form>
              </section>

              <section className="bg-slate-900 p-6 rounded-3xl border border-slate-800 mt-4">
                <div className="flex justify-between items-center mb-5">
                  <h2 className="text-xs font-bold text-slate-400 uppercase tracking-widest">Validação de Contratos</h2>
                  <span className="text-[10px] bg-slate-800 text-slate-300 px-2 py-1 rounded font-mono uppercase tracking-widest">ITBI: {ROLETA_ALIQUOTAS[salaDados?.aliquotaIndex || 0]}%</span>
                </div>
                {transferenciasPendentes.length > 0 ? transferenciasPendentes.map(t => {
                   const propInfo = (propriedadesData as any)[t.propriedadeKey];
                   return (
                     <div key={t.id} className="bg-slate-950 border border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row gap-4 items-center justify-between mb-3">
                       <div className="flex-1"><h4 className="text-sm font-bold text-white uppercase">{propInfo?.nome}</h4><p className="text-[10px] font-bold text-slate-500 uppercase mt-1">De <span className="text-red-400">{t.vendedorNome}</span> para <span className="text-emerald-400">{t.compradorNome}</span></p></div>
                       <div className="flex items-center gap-2">
                         <button onClick={() => processarContrato(t, 'APROVAR')} className="bg-emerald-600 text-white px-4 py-3 rounded-lg text-[9px] font-bold uppercase transition-colors hover:bg-emerald-500">Aprovar & Cobrar ITBI</button>
                         <button onClick={() => processarContrato(t, 'REJEITAR')} className="bg-slate-800 text-slate-400 px-4 py-3 rounded-lg text-[9px] font-bold uppercase transition-colors hover:bg-slate-700 hover:text-white">Rejeitar</button>
                       </div>
                     </div>
                   )
                }) : <p className="text-xs text-center text-slate-600 font-bold uppercase py-6 border border-slate-800 border-dashed rounded-2xl">Sem transferências pendentes</p>}
              </section>
            </div>
          )}

          {abaInterna === 'JORNAL' && (
             <section className="bg-slate-900 p-6 rounded-3xl border border-amber-900/30 shadow-lg">
                <h2 className="text-xs font-bold text-amber-400 uppercase tracking-widest mb-4 flex items-center gap-2"><span className="text-lg">📰</span> Emissora Central</h2>
                <button disabled={isProcessing} onClick={async () => {
                   const m = manchetesData[Math.floor(Math.random() * manchetesData.length)];
                   await addDoc(collection(db, 'partidas', salaId!, 'manchetes'), { ...m, criadaEm: new Date().toISOString() });
                   toast.success("Notícia gerada.");
                }} className="w-full py-5 bg-amber-600 text-white font-black text-sm uppercase rounded-xl shadow-lg mb-6">🚨 Sortear Nova Manchete</button>
                <div className="space-y-4">
                  {manchetesVigentes.map((m, idx) => (
                    <div key={m.id} className={`border rounded-2xl p-5 ${getCorManchete(m.tipo)} ${idx === 0 ? 'ring-2 ring-amber-500/50 shadow-lg' : 'opacity-75'}`}>
                      <div className="flex justify-between items-start mb-2">
                        <span className="text-[8px] font-black uppercase tracking-[0.2em] px-2 py-1 rounded bg-black/30 border border-inherit">Tipo: {m.tipo.replace('_', ' ')}</span>
                        {idx === 0 && <span className="text-[8px] font-bold uppercase text-white bg-red-600 px-2 py-1 rounded animate-pulse">Última Notícia</span>}
                      </div>
                      <h3 className="text-lg font-black uppercase tracking-tight text-white mb-2">{m.titulo}</h3>
                      <p className="text-xs font-medium text-white/80 leading-relaxed mb-4">{m.texto}</p>
                      <div className="bg-black/40 p-3 rounded-xl border border-inherit border-opacity-30">
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Impacto (O que fazer):</p>
                        <p className="text-xs font-mono font-bold text-white">{m.efeito}</p>
                      </div>
                    </div>
                  ))}
                </div>
             </section>
          )}

        </main>
      </div>
    </div>
  );
}
