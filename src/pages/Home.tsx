// src/pages/Home.tsx
import { useEffect, useState } from 'react';
import { collection, onSnapshot, setDoc, deleteDoc, doc, query, orderBy } from 'firebase/firestore';
import { useNavigate } from 'react-router-dom';
import { db } from '../config/firebase';
import type { Partida } from '../types';
import { gerarCodigoSala } from '../utils';

export default function Home() {
  const navigate = useNavigate();
  const [salasAtivas, setSalasAtivas] = useState<Partida[]>([]);
  const [salasFinalizadas, setSalasFinalizadas] = useState<Partida[]>([]);
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    const q = query(collection(db, 'partidas'), orderBy('criadaEm', 'desc'));
    const unsub = onSnapshot(q, (snapshot) => {
      const ativas: Partida[] = [];
      const finalizadas: Partida[] = [];
      
      snapshot.forEach(doc => {
        const data = { id: doc.id, ...doc.data() } as Partida;
        if (data.status === 'FINALIZADA') finalizadas.push(data);
        else ativas.push(data);
      });

      setSalasAtivas(ativas);
      setSalasFinalizadas(finalizadas.slice(0, 5));
    });

    return () => unsub();
  }, []);

  const criarNovaSala = async () => {
    setIsCreating(true);
    const codigoCurto = gerarCodigoSala();
    try {
      await setDoc(doc(db, 'partidas', codigoCurto), {
        criadaEm: new Date().toISOString(),
        status: 'AGUARDANDO',
        aliquotaIndex: 0,
        poupancaTrancada: true,
      });
      sessionStorage.setItem(`bank_auth_${codigoCurto}`, 'true');
      navigate(`/banco/${codigoCurto}`);
    } catch (error) {
      alert("Erro ao criar sessão.");
    } finally {
      setIsCreating(false);
    }
  };

  const deletarSala = async (id: string | undefined) => {
    if (!id) return;
    if (window.confirm("Deseja excluir esta sala permanentemente?")) {
      await deleteDoc(doc(db, 'partidas', id));
    }
  };

  return (
    <div className="bg-slate-950 text-white min-h-screen p-6 md:p-10 flex flex-col items-center">
      <div className="w-full max-w-5xl space-y-8 mt-10">
        
        <header className="text-center space-y-4 mb-12">
          <div className="inline-flex items-center justify-center w-20 h-20 bg-slate-900 border border-slate-700 rounded-3xl text-4xl shadow-2xl mb-2">🏛️</div>
          <h1 className="text-4xl md:text-5xl font-black uppercase tracking-tighter bg-linear-to-r from-emerald-400 to-teal-500 bg-clip-text text-transparent">Magnata Capital</h1>
          <p className="text-sm font-bold text-slate-500 uppercase tracking-[0.3em]">Sistema Central do Estado</p>
        </header>

        <div className="flex flex-col sm:flex-row gap-4 w-full">
          <button onClick={() => navigate('/login')} className="flex-1 py-6 bg-slate-800 hover:bg-slate-700 text-emerald-400 border border-slate-700 rounded-3xl font-black text-sm uppercase tracking-widest transition-all shadow-lg active:scale-95">
            Entrar como Jogador
          </button>
          <button disabled={isCreating} onClick={criarNovaSala} className="flex-1 py-6 bg-emerald-600 hover:bg-emerald-500 text-white rounded-3xl font-black text-sm uppercase tracking-widest shadow-[0_0_40px_rgba(16,185,129,0.3)] transition-all active:scale-95 disabled:opacity-50">
            {isCreating ? 'Inicializando...' : 'Novo Jogo (Estado)'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mt-8">
          {/* SESSÕES ATIVAS */}
          <section className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-xl">
            <h2 className="text-xs font-bold text-emerald-400 uppercase tracking-widest mb-6 flex items-center gap-2"><span>🟢</span> Sessões Ativas</h2>
            <div className="space-y-3">
              {salasAtivas.length > 0 ? salasAtivas.map(sala => (
                <div key={sala.id} className="bg-slate-950 border border-slate-800 rounded-2xl p-4 flex items-center justify-between group hover:border-emerald-900/50 transition-all">
                    <div>
                    <p className="text-xs font-black text-white uppercase tracking-widest">{sala.id}</p>
                    <p className="text-[10px] text-slate-500 uppercase mt-1">Status: {sala.status}</p>
                    </div>
                    <div className="flex gap-2">
                    <button 
                        onClick={() => navigate(`/banco/login/${sala.id}`)} 
                        className="px-4 py-2 bg-emerald-950/50 text-emerald-500 hover:bg-emerald-900 rounded-xl text-[10px] font-bold uppercase transition-colors"
                    >
                        Acessar
                    </button>
                    <button onClick={() => deletarSala(sala.id)} className="px-3 py-2 bg-red-950/30 text-red-500 hover:bg-red-900/50 rounded-xl text-[10px] font-bold uppercase transition-colors">🗑️</button>
                    </div>
                </div>
                )) : <p className="text-[10px] text-slate-600 uppercase text-center py-8">Nenhuma sessão ativa</p>}
            </div>
          </section>

          {/* HISTÓRICO DE SESSÕES */}
          <section className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-xl">
            <h2 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-6 flex items-center gap-2"><span>📜</span> Histórico Recente</h2>
            <div className="space-y-3">
              {salasFinalizadas.length > 0 ? salasFinalizadas.map(sala => (
                <div key={sala.id} className="bg-slate-950 border border-slate-800 rounded-2xl p-4 flex items-center justify-between opacity-70 hover:opacity-100 transition-all">
                  <div>
                    <p className="text-xs font-black text-slate-400 uppercase tracking-widest">{sala.id}</p>
                    <p className="text-[9px] text-slate-600 uppercase mt-1">Encerrada: {sala.finalizadaEm ? new Date(sala.finalizadaEm).toLocaleDateString() : 'N/A'}</p>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => { sessionStorage.setItem(`bank_auth_${sala.id}`, 'true'); navigate(`/banco/${sala.id}`); }} className="px-4 py-2 bg-slate-800 text-slate-400 hover:text-white rounded-xl text-[10px] font-bold uppercase transition-colors">Ver Relatório</button>
                    <button onClick={() => deletarSala(sala.id)} className="px-3 py-2 bg-red-950/10 text-red-900 hover:bg-red-900/50 rounded-xl text-[10px] font-bold uppercase transition-colors">🗑️</button>
                  </div>
                </div>
              )) : <p className="text-[10px] text-slate-600 uppercase text-center py-8">Histórico vazio</p>}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
