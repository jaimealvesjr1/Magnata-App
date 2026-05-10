import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { doc, collection, writeBatch, onSnapshot, query, orderBy, limit } from 'firebase/firestore';
import { db } from '../config/firebase';
import { v4 as uuidv4 } from 'uuid';
import objetivosData from '../data/objetivos.json';

const PRESET_COLORS = ['#10B981', '#3B82F6', '#8B5CF6', '#F59E0B', '#EF4444', '#EC4899', '#06B6D4', '#EAB308'];

export default function Dashboard() {
  
  // Estados para navegação das abas da tela inicial
  const [view, setView] = useState<'SALAS' | 'CRIAR' | 'LOBBY'>('SALAS');
  
  // Estado das Salas Abertas do Firebase
  const [salasAbertas, setSalasAbertas] = useState<any[]>([]);
  
  // Estado da Sala Atual do usuário (Lobby)
  const [salaAtiva, setSalaAtiva] = useState<string | null>(localStorage.getItem('salaAtiva'));
  const [jogadoresSala, setJogadoresSala] = useState<any[]>([]);
  
  // Estado do formulário de criação
  const [saldoInicial, setSaldoInicial] = useState(500000);
  const [dificuldade, setDificuldade] = useState(3);
  const [jogadoresForm, setJogadoresForm] = useState([
    { id: uuidv4(), nome: '', cor: PRESET_COLORS[0] },
    { id: uuidv4(), nome: '', cor: PRESET_COLORS[1] }
  ]);
  const [loading, setLoading] = useState(false);

  // EFEITO 1: Busca as salas criadas recentemente no sistema
  useEffect(() => {
    const q = query(collection(db, 'partidas'), orderBy('criadaEm', 'desc'), limit(10));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const salas: any[] = [];
      snapshot.forEach(doc => salas.push({ id: doc.id, ...doc.data() }));
      setSalasAbertas(salas);
    });
    return () => unsubscribe();
  }, []);

  // EFEITO 2: Se o usuário estiver em uma sala (Lobby), foca nela
  useEffect(() => {
    if (salaAtiva) {
      setView('LOBBY');
      const jogadoresRef = collection(db, 'partidas', salaAtiva, 'jogadores');
      const unsubscribe = onSnapshot(jogadoresRef, (snapshot) => {
        const lista: any[] = [];
        snapshot.forEach((doc) => lista.push({ id: doc.id, ...doc.data() }));
        setJogadoresSala(lista);
      });
      return () => unsubscribe();
    } else {
      setView('SALAS');
    }
  }, [salaAtiva]);

  const addJogador = () => {
    if (jogadoresForm.length < 8) {
      setJogadoresForm([...jogadoresForm, { id: uuidv4(), nome: '', cor: PRESET_COLORS[jogadoresForm.length % PRESET_COLORS.length] }]);
    }
  };

  const removeJogador = () => {
    if (jogadoresForm.length > 2) {
      setJogadoresForm(jogadoresForm.slice(0, -1));
    }
  };

  const updateJogador = (index: number, field: string, value: string) => {
    const novos = [...jogadoresForm];
    novos[index] = { ...novos[index], [field]: value };
    setJogadoresForm(novos);
  };

  const criarPartida = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      const salaId = uuidv4().substring(0, 6).toUpperCase(); 
      const batch = writeBatch(db);
      const salaRef = doc(db, 'partidas', salaId);
      
      batch.set(salaRef, {
        criadaEm: new Date().toISOString(),
        inflacaoAcumulada: 1.0,
        poupancaTrancada: false,
        dificuldade: dificuldade,
        leilaoAtual: {},
        manchetesVigentes: [],
        cobrancasParceladas: {},
        historicoBanco: []
      });

      const poolObjetivos = [...objetivosData].sort(() => 0.5 - Math.random());

      jogadoresForm.forEach((jog) => {
        const jogRef = doc(collection(salaRef, 'jogadores'), jog.id);
        const objetivo = poolObjetivos.pop() || "Dominar o Mercado: R$ 1M de saldo total.";
        
        batch.set(jogRef, {
          nome: jog.nome.trim(),
          cor: jog.cor,
          saldo: saldoInicial,
          poupanca: 0,
          pin: null,
          objetivo: objetivo,
          inventario: [],
          historico: []
        });
      });

      await batch.commit();
      
      localStorage.setItem('salaAtiva', salaId);
      setSalaAtiva(salaId); 

    } catch (error) {
      console.error("Erro ao criar sala:", error);
      alert("Erro ao processar a abertura da Sala.");
    } finally {
      setLoading(false);
    }
  };

  const entrarNaSala = (id: string) => {
    localStorage.setItem('salaAtiva', id);
    setSalaAtiva(id);
  };

  const formatBRL = (valor: number) => valor?.toLocaleString('pt-BR');

  return (
    <div className="max-w-3xl mx-auto mt-10">
      
      {/* HEADER CORPORATIVO */}
      <div className="text-center mb-10">
        <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-slate-900 border border-slate-800 text-3xl shadow-xl mb-4">
          📈
        </div>
        <h1 className="text-3xl font-black tracking-tight text-white">MAGNATA</h1>
        <p className="text-xs font-bold text-slate-500 uppercase tracking-widest mt-2">Plataforma de Liquidação Financeira</p>
      </div>

      <div className="bg-slate-900 rounded-3xl shadow-2xl overflow-hidden border border-slate-800">
        
        {/* LOBBY ATIVO */}
        {view === 'LOBBY' && salaAtiva && (
          <div className="p-8">
            <div className="flex justify-between items-center mb-8 border-b border-slate-800 pb-4">
              <div>
                <h2 className="text-xl font-black text-white">Sala Ativa</h2>
                <p className="text-xs font-mono text-emerald-400">ID DA SALA: {salaAtiva}</p>
              </div>
              <button onClick={() => { localStorage.removeItem('salaAtiva'); setSalaAtiva(null); }} className="text-[10px] font-bold text-slate-400 hover:text-white uppercase tracking-widest px-4 py-2 bg-slate-800 rounded-lg transition-colors">
                Sair da Sala
              </button>
            </div>

            <div className="space-y-6">
              {/* CARTÃO BANCO CENTRAL */}
              <Link to={`/banco/login/${salaAtiva}`} className="group flex items-center justify-between p-5 bg-linear-to-r from-slate-800 to-slate-900 rounded-2xl border border-slate-700 hover:border-emerald-500 transition-all shadow-lg">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center text-2xl">🏛️</div>
                  <div>
                    <span className="block font-black text-white uppercase tracking-wide">Banco Central</span>
                    <span className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">Acesso Administrativo</span>
                  </div>
                </div>
                <span className="text-slate-600 group-hover:text-emerald-400 transition-colors">➔</span>
              </Link>

              {/* CONTAS DOS JOGADORES */}
              <div>
                <h3 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-3 ml-1">Contas Correntes Abertas</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {jogadoresSala.map((jog) => (
                    <Link key={jog.id} to={`/jogador/login/${salaAtiva}/${jog.id}`} 
                       className="flex items-center gap-4 p-4 bg-slate-950 rounded-2xl border border-slate-800 hover:border-slate-600 transition-all group relative overflow-hidden">
                      <div className="absolute left-0 top-0 bottom-0 w-1" style={{ backgroundColor: jog.cor }}></div>
                      <div className="w-10 h-10 rounded-full flex items-center justify-center text-slate-900 text-sm font-black shadow-md ml-2" 
                           style={{ backgroundColor: jog.cor }}>
                        {jog.nome[0].toUpperCase()}
                      </div>
                      <div className="flex-1">
                        <span className="block font-bold text-slate-200 truncate">{jog.nome}</span>
                        <span className="text-[10px] font-mono text-emerald-500">R$ {formatBRL(jog.saldo)}</span>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* LISTA DE SALAS OU CRIAÇÃO */}
        {(view === 'SALAS' || view === 'CRIAR') && (
          <>
            {/* ABAS DE NAVEGAÇÃO */}
            <div className="flex border-b border-slate-800 bg-slate-950">
              <button 
                onClick={() => setView('SALAS')} 
                className={`flex-1 py-4 text-xs font-black uppercase tracking-widest transition-colors ${view === 'SALAS' ? 'text-emerald-400 border-b-2 border-emerald-400 bg-slate-900' : 'text-slate-500 hover:text-slate-300 hover:bg-slate-900/50'}`}
              >
                Salas Abertas
              </button>
              <button 
                onClick={() => setView('CRIAR')} 
                className={`flex-1 py-4 text-xs font-black uppercase tracking-widest transition-colors ${view === 'CRIAR' ? 'text-emerald-400 border-b-2 border-emerald-400 bg-slate-900' : 'text-slate-500 hover:text-slate-300 hover:bg-slate-900/50'}`}
              >
                Criar Sala de Negociação
              </button>
            </div>

            <div className="p-8">
              {view === 'SALAS' && (
                <div className="space-y-3">
                  {salasAbertas.length > 0 ? (
                    salasAbertas.map(sala => (
                      <div key={sala.id} className="flex items-center justify-between p-4 bg-slate-950 rounded-xl border border-slate-800 hover:border-slate-700 transition-colors">
                        <div>
                          <p className="font-mono text-emerald-400 font-bold">{sala.id}</p>
                          <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mt-1">
                            Criada: {new Date(sala.criadaEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                          </p>
                        </div>
                        <button onClick={() => entrarNaSala(sala.id)} className="px-4 py-2 bg-emerald-600/10 text-emerald-500 hover:bg-emerald-600 hover:text-white rounded-lg text-xs font-bold uppercase tracking-widest transition-all">
                          Acessar
                        </button>
                      </div>
                    ))
                  ) : (
                    <div className="text-center py-10">
                      <p className="text-slate-500 text-sm font-bold uppercase tracking-widest">Nenhuma sala ativo no momento.</p>
                    </div>
                  )}
                </div>
              )}

              {view === 'CRIAR' && (
                <form onSubmit={criarPartida} className="space-y-6">
                  
                  {/* NOVO BLOCO: SELETOR DE MODO DE JOGO */}
                  <div className="bg-slate-950 p-5 rounded-2xl border border-slate-800 space-y-3">
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest">Modo de Jogo Econômico</label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <button type="button" onClick={() => setDificuldade(1)} className={`p-3 rounded-xl border flex flex-col items-center text-center transition-all ${dificuldade === 1 ? 'bg-emerald-950/40 border-emerald-500 text-emerald-400' : 'bg-slate-900 border-slate-800 text-slate-500 hover:border-slate-700'}`}>
                        <span className="text-xl mb-1">🟢</span>
                        <span className="text-[10px] font-black uppercase tracking-widest">Economia Simples</span>
                        <span className="text-[8px] mt-1 opacity-70">Apenas Imóveis e Pix.</span>
                      </button>
                      <button type="button" onClick={() => setDificuldade(2)} className={`p-3 rounded-xl border flex flex-col items-center text-center transition-all ${dificuldade === 2 ? 'bg-amber-950/40 border-amber-500 text-amber-400' : 'bg-slate-900 border-slate-800 text-slate-500 hover:border-slate-700'}`}>
                        <span className="text-xl mb-1">🟡</span>
                        <span className="text-[10px] font-black uppercase tracking-widest">Mercado Regulado</span>
                        <span className="text-[8px] mt-1 opacity-70">Adiciona Fundo DI e BNDES.</span>
                      </button>
                      <button type="button" onClick={() => setDificuldade(3)} className={`p-3 rounded-xl border flex flex-col items-center text-center transition-all ${dificuldade === 3 ? 'bg-rose-950/40 border-rose-500 text-rose-400' : 'bg-slate-900 border-slate-800 text-slate-500 hover:border-slate-700'}`}>
                        <span className="text-xl mb-1">🔴</span>
                        <span className="text-[10px] font-black uppercase tracking-widest">Capitalismo Selvagem</span>
                        <span className="text-[8px] mt-1 opacity-70">Jogo Completo c/ Tesouro e IGF.</span>
                      </button>
                    </div>
                  </div>

                  {/* BLOCO EXISTENTE DO SALDO INICIAL */}
                  <div className="bg-slate-950 p-5 rounded-2xl border border-slate-800">
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-3">
                      Saldo Inicial
                    </label>
                    <div className="relative">
                      <span className="absolute left-4 top-1/2 -translate-y-1/2 text-lg font-black text-slate-600">R$</span>
                      <input 
                        type="number" 
                        value={saldoInicial} 
                        onChange={(e) => setSaldoInicial(Number(e.target.value))}
                        required 
                        className="w-full pl-12 pr-4 py-3 bg-slate-900 rounded-xl font-mono text-xl font-bold text-white border border-slate-800 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 outline-none transition-all"
                      />
                    </div>
                  </div>

                  <div className="space-y-3">
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 ml-1">
                      Titulares das Contas (Mín 2)
                    </label>
                    
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {jogadoresForm.map((jog, index) => (
                        <div key={jog.id} className="flex gap-2 p-2 bg-slate-950 rounded-xl border border-slate-800 items-center focus-within:border-slate-600 transition-colors">
                          <input 
                            type="color" 
                            value={jog.cor} 
                            onChange={(e) => updateJogador(index, 'cor', e.target.value)}
                            className="w-8 h-8 rounded-lg cursor-pointer border-0 p-0 bg-transparent shrink-0"
                          />
                          <input 
                            type="text" 
                            placeholder="Nome..." 
                            value={jog.nome}
                            onChange={(e) => updateJogador(index, 'nome', e.target.value)}
                            required
                            className="flex-1 bg-transparent border-0 font-bold text-sm text-white uppercase outline-none placeholder-slate-700"
                          />
                        </div>
                      ))}
                    </div>
                    
                    <div className="flex gap-2 pt-2">
                      <button type="button" onClick={addJogador} disabled={jogadoresForm.length >= 8} className="flex-1 py-3 bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white disabled:opacity-50 font-bold rounded-xl transition-all uppercase text-[10px] tracking-widest border border-slate-700">
                        + Titular
                      </button>
                      <button type="button" onClick={removeJogador} disabled={jogadoresForm.length <= 2} className="px-5 py-3 bg-red-950/30 text-red-500 hover:bg-red-900/50 disabled:opacity-30 font-bold rounded-xl transition-all border border-red-900/50">
                        🗑️
                      </button>
                    </div>
                  </div>

                  <button disabled={loading} type="submit" className="w-full mt-4 py-5 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 disabled:text-slate-500 text-white font-black rounded-xl shadow-lg transition-all active:scale-95 uppercase text-sm tracking-widest">
                    {loading ? 'Processando Lote...' : 'Abrir Contas e Emitir Liquidez'}
                  </button>
                </form>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
