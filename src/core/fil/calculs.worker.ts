import { executer, type Demande } from './calculs';
import { servir } from './servir';

servir<Demande>(executer);
