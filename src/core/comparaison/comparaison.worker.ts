import { servir } from '../fil/servir';
import { executer, type Demande } from './taches';

servir<Demande>(executer);
