-- Apart bestand: PostgreSQL mag een nieuwe enumwaarde pas na de commit gebruiken.
ALTER TYPE "AccountKind" ADD VALUE 'FAMILY';
