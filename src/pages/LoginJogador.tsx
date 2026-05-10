import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { doc, setDoc, collection, onSnapshot } from 'firebase/firestore';
import { db } from '../config/firebase';
import objetivosData from '../data/objetivos.json';

const CORES_DISPONIVEIS = [
  '#10B981', '#3B82F6', '#8B5CF6', '#F59E0B', '#EF4444', 
  '#EC4899', '#06B6D4', '#EAB308', '#6366F1', '#F43F5E'
];

interface JogadorExistente { id: string; nome: string; cor: string; pin: string; }

export default function LoginJogador() {
  const navigate = useNavigate();
  const [codigoSala, setCodigoSala] = useState('');
  const [jogadoresSala, setJogadoresSala] = useState<JogadorExistente[]>([]);
  const [jogadorSelecionado, setJogadorSelecionado] = useState<JogadorExistente | null>(null);
  
  const [etapa, setEtapa] = useState<'SALA' | 'IDENTIDADE' | 'OBJETIVOS'>('SALA');
  const [nomeNovo, setNomeNovo] = useState('');
  const [corNova, setCorNova] = useState('');
  const [pin, setPin] = useState('');
  const [opcoesObjetivos, setOpcoesObjetivos] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (codigoSala.length >= 6) {
      const salaRef = codigoSala.trim().toUpperCase();
      const unsub = onSnapshot(collection(db, 'partidas', salaRef, 'jogadores'), (snapshot) => {
        const lista: JogadorExistente[] = [];
        snapshot.forEach(doc => lista.push({ id: doc.id, ...doc.data() } as JogadorExistente));
        setJogadoresSala(lista);
      });
      return () => unsub();
    } else {
      // Limpa a lista se o usuário apagar o código
      setJogadoresSala([]);
    }
  }, [codigoSala]);

  const sortearMetas = () => {
    if (!nomeNovo || !corNova || pin.length < 4) return alert("Preencha todos os dados.");
    // Sorteia 3 opções únicas
    const sorteados = [...objetivosData].sort(() => 0.5 - Math.random()).slice(0, 3);
    setOpcoesObjetivos(sorteados);
    setEtapa('OBJETIVOS');
  };

  const finalizarCadastro = async (metaEscolhida: any) => {
    setIsLoading(true);
    const salaCode = codigoSala.trim().toUpperCase();
    const jogadorId = `jog_${Date.now()}`;
    try {
      await setDoc(doc(db, 'partidas', salaCode, 'jogadores', jogadorId), {
        nome: nomeNovo.trim(),
        cor: corNova,
        pin: pin,
        objetivo: metaEscolhida, // Agora salva o objeto inteiro
        tarefasConcluidas: [false, false, false, false], // Novo: Checklist zerado
        declarouVitoria: false, // Novo: Status de vitória
        saldo: 1000000,
        poupanca: 0,
        inventario: [],
        licitacoes: [],
        entrouEm: new Date().toISOString()
      });
      sessionStorage.setItem(`auth_${salaCode}_${jogadorId}`, 'true');
      navigate(`/jogador/${salaCode}/${jogadorId}`);
    } catch (e) { alert("Erro ao conectar."); } 
    finally { setIsLoading(false); }
  };

  const realizarLoginExistente = () => {
    if (jogadorSelecionado?.pin === pin) {
      const salaCode = codigoSala.trim().toUpperCase();
      sessionStorage.setItem(`auth_${salaCode}_${jogadorSelecionado.id}`, 'true');
      navigate(`/jogador/${salaCode}/${jogadorSelecionado.id}`);
    } else {
      alert("PIN incorreto.");
      setPin('');
    }
  };

  return (
    <div className="bg-slate-950 text-white min-h-screen flex flex-col items-center justify-center p-4 overflow-x-hidden">
      <div className="w-full max-w-lg space-y-8">
        
        {etapa === 'SALA' && (
          <div className="space-y-8 animate-in fade-in zoom-in-95">
            <div className="text-center">
              <div className="inline-flex items-center justify-center w-20 h-20 bg-slate-900 border border-slate-800 rounded-3xl text-4xl shadow-2xl mb-4">💼</div>
              <h1 className="text-3xl font-black uppercase tracking-tighter">Magnata Capital</h1>
            </div>
            
            <div className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-xl">
              <input type="text" value={codigoSala} onChange={e => setCodigoSala(e.target.value)} placeholder="CÓDIGO DA SALA" maxLength={6} className="w-full p-5 bg-slate-950 border border-slate-800 rounded-2xl text-emerald-400 font-mono font-black text-xl text-center uppercase outline-none focus:border-emerald-500 transition-colors" />
            </div>

            {/* CORREÇÃO: Mostra o bloco assim que o código atinge 6 dígitos */}
            {codigoSala.length >= 6 && (
              <div className="bg-slate-900 p-6 rounded-3xl border border-slate-800 shadow-xl space-y-4 animate-in fade-in slide-in-from-bottom-4">
                
                {jogadoresSala.length > 0 && (
                  <>
                    <h2 className="text-xs font-black text-slate-500 uppercase tracking-widest text-center">Titulares da Sessão</h2>
                    <div className="grid grid-cols-1 gap-2">
                      {jogadoresSala.map(j => (
                        <button key={j.id} onClick={() => { setJogadorSelecionado(j); setEtapa('IDENTIDADE'); }} className="flex items-center gap-4 p-4 bg-slate-950 border border-slate-800 rounded-2xl hover:border-emerald-500 transition-all">
                          <div className="w-3 h-3 rounded-full" style={{ backgroundColor: j.cor }}></div>
                          <span className="font-bold uppercase text-xs">{j.nome}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {jogadoresSala.length < 10 && (
                  <button onClick={() => setEtapa('IDENTIDADE')} className="w-full py-4 mt-2 border-2 border-dashed border-emerald-900/50 text-emerald-500 font-bold uppercase text-xs rounded-2xl hover:border-emerald-500 hover:text-emerald-400 transition-all">
                    + Abrir Nova Conta
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {etapa === 'IDENTIDADE' && (
          <div className="bg-slate-900 p-8 rounded-[2.5rem] border border-slate-800 shadow-2xl space-y-6 animate-in slide-in-from-right-4">
            <button onClick={() => { setEtapa('SALA'); setJogadorSelecionado(null); }} className="text-slate-500 text-[10px] font-black uppercase tracking-widest">&larr; Voltar à Seleção</button>
            <div className="text-center">
               <h2 className="text-xl font-black uppercase">{jogadorSelecionado ? 'Confirmar Identidade' : 'Nova Conta'}</h2>
               {jogadorSelecionado && <p className="text-emerald-500 font-bold uppercase text-xs mt-1">{jogadorSelecionado.nome}</p>}
            </div>

            {!jogadorSelecionado && (
              <>
                <input type="text" value={nomeNovo} onChange={e => setNomeNovo(e.target.value)} placeholder="NOME DO MAGNATA" className="w-full p-4 bg-slate-950 border border-slate-800 rounded-xl font-bold outline-none focus:border-emerald-500 transition-colors" />
                <div className="grid grid-cols-5 gap-2 bg-slate-950 p-3 rounded-xl border border-slate-800">
                  {CORES_DISPONIVEIS.map(c => (
                    <button key={c} disabled={jogadoresSala.some(j => j.cor === c)} onClick={() => setCorNova(c)} className={`aspect-square rounded-full transition-all ${corNova === c ? 'ring-4 ring-white scale-110' : ''} ${jogadoresSala.some(j => j.cor === c) ? 'opacity-10 grayscale' : 'hover:scale-105'}`} style={{ backgroundColor: c }} />
                  ))}
                </div>
              </>
            )}

            <input type="password" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').substring(0,4))} required placeholder="PIN" inputMode="numeric" className="w-full p-5 bg-slate-950 border border-slate-800 rounded-2xl text-white text-center font-mono text-3xl tracking-[1em] outline-none focus:border-emerald-500 transition-colors" />

            {/* CORREÇÃO: Removida a duplicação de texto no botão */}
            <button disabled={isLoading} onClick={jogadorSelecionado ? realizarLoginExistente : sortearMetas} className="w-full py-6 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:active:scale-100 text-white font-black uppercase rounded-2xl shadow-lg transition-all active:scale-95">
              {isLoading ? 'PROCESSANDO...' : (jogadorSelecionado ? 'DESBLOQUEAR CONTA' : 'SORTEAR MISSÕES')}
            </button>
          </div>
        )}

        {etapa === 'OBJETIVOS' && (
          <div className="space-y-6 animate-in zoom-in-95">
            <div className="text-center">
              <h2 className="text-2xl font-black uppercase tracking-tight">Escolha sua Meta</h2>
              <p className="text-[10px] text-emerald-500 font-bold uppercase tracking-widest mt-1">Sua estratégia começa agora</p>
            </div>
            <div className="grid grid-cols-1 gap-4">
              {opcoesObjetivos.map((obj: any, i) => (
                <button disabled={isLoading} key={i} onClick={() => finalizarCadastro(obj)} className="p-6 bg-slate-900 border border-slate-800 rounded-3xl text-left hover:border-emerald-500 transition-all group active:scale-95 disabled:opacity-50 disabled:active:scale-100">
                  <h3 className="font-black text-emerald-400 uppercase mb-2">{obj.titulo}</h3>
                  <ul className="space-y-1">
                    {obj.tarefas.map((t: string, idx: number) => (
                      <li key={idx} className="text-[10px] text-slate-400 group-hover:text-slate-300">• {t}</li>
                    ))}
                  </ul>
                </button>
              ))}
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
