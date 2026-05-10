import { useState, useEffect } from 'react';
import { collection, doc, onSnapshot, query, where, orderBy, limit } from 'firebase/firestore';
import { db } from '../config/firebase';
import type { Partida, Jogador } from '../types';

// 1. Hook para dados gerais da sala (Usado pelo Banco e Jogador)
export const useSalaGeral = (salaId: string | undefined) => {
  const [salaDados, setSalaDados] = useState<Partida | null>(null);
  const [jogadores, setJogadores] = useState<Jogador[]>([]);
  const [leilao, setLeilao] = useState<any>(null);
  const [manchetesVigentes, setManchetesVigentes] = useState<any[]>([]);

  useEffect(() => {
    if (!salaId) return;

    const unsubSala = onSnapshot(doc(db, 'partidas', salaId), (doc) =>
      setSalaDados(doc.exists() ? { id: doc.id, ...doc.data() } as Partida : null)
    );

    const unsubJogadores = onSnapshot(collection(db, 'partidas', salaId, 'jogadores'), (snapshot) => {
      const lista: Jogador[] = [];
      snapshot.forEach(doc => lista.push({ id: doc.id, ...doc.data() } as Jogador));
      setJogadores(lista);
    });

    const unsubLeilao = onSnapshot(doc(db, 'partidas', salaId, 'leilao', 'atual'), (d) =>
      setLeilao(d.exists() && d.data().ativo ? d.data() : null)
    );

    const unsubManchetes = onSnapshot(query(collection(db, 'partidas', salaId, 'manchetes'), orderBy('criadaEm', 'desc'), limit(4)), (s) => {
      const l: any[] = [];
      s.forEach(d => l.push({ id: d.id, ...d.data() }));
      setManchetesVigentes(l);
    });

    return () => { unsubSala(); unsubJogadores(); unsubLeilao(); unsubManchetes(); };
  }, [salaId]);

  return { salaDados, jogadores, leilao, manchetesVigentes };
};

// 2. Hook específico para a burocracia pesada do Estado (PainelBanco)
export const useEstadoBurocracia = (salaId: string | undefined) => {
  const [solicitacoesEstado, setSolicitacoesEstado] = useState<any[]>([]);
  const [salariosPendentes, setSalariosPendentes] = useState<any[]>([]);
  const [transferenciasPendentes, setTransferenciasPendentes] = useState<any[]>([]);
  const [transacoesGlobais, setTransacoesGlobais] = useState<any[]>([]);
  const [aquisicoesHostis, setAquisicoesHostis] = useState<any[]>([]);
  const [tesouroLotes, setTesouroLotes] = useState<any[]>([]);
  const [dividasAtivas, setDividasAtivas] = useState<any[]>([]);

  useEffect(() => {
    if (!salaId) return;

    const unsubSol = onSnapshot(query(collection(db, 'partidas', salaId, 'solicitacoes_estado'), where('status', '==', 'PENDENTE')), (s) => {
      const l: any[] = []; s.forEach(d => l.push({ id: d.id, ...d.data() })); setSolicitacoesEstado(l);
    });
    const unsubSalarios = onSnapshot(query(collection(db, 'partidas', salaId, 'salarios'), where('status', '==', 'PENDENTE')), (s) => {
      const l: any[] = []; s.forEach(d => l.push({ id: d.id, ...d.data() })); setSalariosPendentes(l);
    });
    const unsubTransf = onSnapshot(query(collection(db, 'partidas', salaId, 'transferencias'), where('status', '==', 'PENDENTE')), (s) => {
      const l: any[] = []; s.forEach(d => l.push({ id: d.id, ...d.data() })); setTransferenciasPendentes(l);
    });
    const unsubTransacoes = onSnapshot(query(collection(db, 'partidas', salaId, 'transacoes'), orderBy('criadaEm', 'desc'), limit(20)), (s) => {
      const l: any[] = []; s.forEach(d => l.push({ id: d.id, ...d.data() })); setTransacoesGlobais(l);
    });
    const unsubAquisicoes = onSnapshot(query(collection(db, 'partidas', salaId, 'aquisicoes'), where('status', '==', 'PENDENTE')), (s) => {
      const l: any[] = []; s.forEach(d => l.push({ id: d.id, ...d.data() })); setAquisicoesHostis(l);
    });
    const unsubTesouro = onSnapshot(query(collection(db, 'partidas', salaId, 'tesouro'), where('ativo', '==', true)), (s) => {
      const l: any[] = []; s.forEach(d => l.push({ id: d.id, ...d.data() })); setTesouroLotes(l);
    });
    const unsubDividas = onSnapshot(query(collection(db, 'partidas', salaId, 'dividas'), where('status', '==', 'ATIVA')), (s) => {
      const l: any[] = []; s.forEach(d => l.push({ id: d.id, ...d.data() })); setDividasAtivas(l);
    });

    return () => { unsubSol(); unsubSalarios(); unsubTransf(); unsubTransacoes(); unsubAquisicoes(); unsubTesouro(); unsubDividas(); };
  }, [salaId]);

  return { solicitacoesEstado, salariosPendentes, transferenciasPendentes, transacoesGlobais, aquisicoesHostis, tesouroLotes, dividasAtivas };
};
