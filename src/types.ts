// src/types.ts
export type TipoPropriedade = 'Residencial' | 'Agronegócio' | 'Industrial' | 'Tecnologia' | 'Multinacional';

export interface Propriedade {
  nome: string;
  tipo: TipoPropriedade;
  preco: number;
  melhoria?: string;
  aluguel_base?: number;
  aluguel?: number;
  producao?: number;
  lucro_acao?: number;
  lucro_1_acao?: number;
  expansoes?: number[];
  expansao_maxima?: number | string;
  combo_2?: number;
  combo_3?: number;
}

export interface Jogador {
  id: string;
  nome: string;
  cor: string;
  saldo: number;
  poupanca?: number;
  inventario?: string[];
  licitacoes?: string[];
  pin?: string | null;
  historico?: any[];
  objetivo?: any; 
  tarefasConcluidas?: boolean[];
  declarouVitoria?: boolean;
  pontosExpansao?: number;
  niveisPropriedade?: Record<string, number>;
  preso?: boolean;
  tentativasAquisicao?: Record<string, number>;
  bloqueiosAquisicao?: Record<string, string>;
}

export interface Partida {
  id?: string;
  criadaEm: string;
  status: 'AGUARDANDO' | 'ATIVA' | 'FINALIZADA';
  aliquotaIndex: number;
  poupancaTrancada: boolean;
  inflacaoAcumulada?: number;
  finalizadaEm?: string;
  leilaoAtual?: any;
  manchetesVigentes?: any[];
  cobrancasParceladas?: any;
}

export interface Manchete {
  id?: string;
  titulo: string;
  texto: string;
  efeito: string;
  tipo: string;
}
