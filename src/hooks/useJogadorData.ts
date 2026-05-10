import { useState, useEffect, useRef } from 'react';
import { collection, doc, onSnapshot, query, orderBy, limit } from 'firebase/firestore';
import { db } from '../config/firebase';
import toast from 'react-hot-toast';
import type { Jogador, Partida, Manchete } from '../types';

export const useJogadorData = (salaId: string | undefined, jogadorId: string | undefined) => {
  const [salaDados, setSalaDados] = useState<Partida | null>(null);
  const [jogador, setJogador] = useState<Jogador | null>(null);
  const [outrosJogadores, setOutrosJogadores] = useState<Jogador[]>([]);
  const [dividasAtivas, setDividasAtivas] = useState<any[]>([]);
  const [aquisicaoAlvo, setAquisicaoAlvo] = useState<any>(null);
  const [lotesTesouro, setLotesTesouro] = useState<any[]>([]);
  const [meuTesouro, setMeuTesouro] = useState<any[]>([]);
  const [manchetes, setManchetes] = useState<Manchete[]>([]);
  const [leilao, setLeilao] = useState<any>(null);
  const [transacoes, setTransacoes] = useState<any[]>([]);

  const saldoAnterior = useRef<number>(0);

  useEffect(() => {
    if (!salaId || !jogadorId) return;

    const unsubSala = onSnapshot(doc(db, 'partidas', salaId), (doc) => 
      setSalaDados(doc.exists() ? { id: doc.id, ...doc.data() } as Partida : null)
    );
    
    const unsubJogador = onSnapshot(doc(db, 'partidas', salaId, 'jogadores', jogadorId), (doc) => {
      if (!doc.exists()) return;
      const dados = doc.data() as Jogador;
      if (dados.saldo > saldoAnterior.current && saldoAnterior.current !== 0) {
        toast.success(`Recebido: R$ ${(dados.saldo - saldoAnterior.current).toLocaleString('pt-BR')}`, { icon: '💰' });
      }
      saldoAnterior.current = dados.saldo;
      setJogador({ ...dados, id: doc.id });
    });

    const unsubLista = onSnapshot(collection(db, 'partidas', salaId, 'jogadores'), (snapshot) => {
      const lista: Jogador[] = []; 
      snapshot.forEach(d => { if (d.id !== jogadorId) lista.push({ ...(d.data() as Jogador), id: d.id }); }); 
      setOutrosJogadores(lista);
    });

    const unsubDividas = onSnapshot(query(collection(db, 'partidas', salaId, 'dividas')), (s) => {
      const l: any[] = []; s.forEach(d => l.push({ ...d.data(), id: d.id }));
      setDividasAtivas(l.filter(d => d.status === 'ATIVA' && (d.credorId === jogadorId || d.devedorId === jogadorId)));
    });

    const unsubAq = onSnapshot(query(collection(db, 'partidas', salaId, 'aquisicoes'), orderBy('encerraEm', 'desc')), (s) => {
       let alvo = null;
       s.forEach(d => {
         const data = { ...d.data(), id: d.id } as any;
         if (data.status === 'PENDENTE' && data.defensorId === jogadorId) alvo = data;
       });
       setAquisicaoAlvo(alvo);
    });

    const unsubTesouro = onSnapshot(query(collection(db, 'partidas', salaId, 'tesouro')), (s) => {
      const mercado: any[] = []; const meus: any[] = [];
      s.forEach(d => {
        const t = { ...d.data(), id: d.id } as any;
        if (t.ativo) mercado.push(t);
        if (t.donoId === jogadorId && !t.resgatado) meus.push(t);
      });
      setLotesTesouro(mercado); setMeuTesouro(meus);
    });

    const unsubManchetes = onSnapshot(query(collection(db, 'partidas', salaId, 'manchetes'), orderBy('criadaEm', 'desc'), limit(1)), (s) => {
      const l: Manchete[] = []; s.forEach(d => l.push({ ...(d.data() as Manchete), id: d.id })); setManchetes(l);
    });

    const unsubLeilao = onSnapshot(doc(db, 'partidas', salaId, 'leilao', 'atual'), (d) => 
      setLeilao(d.exists() && d.data().ativo ? d.data() : null)
    );

    const unsubTransacoes = onSnapshot(query(collection(db, 'partidas', salaId, 'transacoes'), orderBy('criadaEm', 'desc'), limit(20)), (s) => {
      const l: any[] = []; s.forEach(d => l.push({ ...d.data(), id: d.id }));
      setTransacoes(l.filter(t => t.envolvidos?.includes(jogadorId) || t.envolvidos?.includes('TODOS')));
    });

    return () => { unsubSala(); unsubJogador(); unsubLista(); unsubDividas(); unsubAq(); unsubTesouro(); unsubManchetes(); unsubLeilao(); unsubTransacoes(); };
  }, [salaId, jogadorId]);

  return { salaDados, jogador, outrosJogadores, dividasAtivas, aquisicaoAlvo, lotesTesouro, meuTesouro, manchetes, leilao, transacoes };
};
