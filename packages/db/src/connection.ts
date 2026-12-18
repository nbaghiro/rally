/** Docker Postgres from docker-compose.yml. Deployed code always passes its own string. */
export const LOCAL_DATABASE_URL = "postgres://rally:rally@localhost:9502/rally";

export function databaseUrl(value: string | undefined): string {
    const url = value?.trim() || LOCAL_DATABASE_URL;
    if (!/^postgres(ql)?:\/\//.test(url)) {
        throw new Error("DATABASE_URL must be a postgres:// connection string.");
    }
    return url;
}
