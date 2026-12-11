# Local PostgreSQL Setup

SeatCue requires **two separate PostgreSQL 16 databases** (`seatcue_dev` and `seatcue_test`) reachable on `localhost:5432`.

## Option A: Docker Compose (when Docker Desktop is available)

`docker-compose.yml` defines a `postgres:16-alpine` service with named volume `seatcue_pgdata`, a `pg_isready` healthcheck, and `docker/postgres/init-databases.sql` to initialize both `seatcue_dev` and `seatcue_test`:

```powershell
docker compose up -d
```

## Option B: WSL2 Ubuntu PostgreSQL 16 (active in this environment)

Because Docker Desktop (`com.docker.service`) requires administrative elevation to start in this Windows session, PostgreSQL 16 (`16.16`) is installed and configured inside the **WSL2 `Ubuntu`** distribution (`systemd=true`) on port `5432`:

- `listen_addresses = '*'` in `/etc/postgresql/16/main/postgresql.conf`
- `scram-sha-256` entries in `/etc/postgresql/16/main/pg_hba.conf` for `127.0.0.1/32`, `::1/128`, and WSL2 host-bridge subnets
- Role `seatcue` (`LOGIN`, `SUPERUSER`) owning `seatcue_dev` and `seatcue_test`

> **WSL2 auto-idle note:** Windows automatically stops an idle WSL2 distribution shortly after the last `wsl.exe` client exits, which stops PostgreSQL. Keep one background WSL session open while developing/testing on Windows:
>
> ```powershell
> wsl -d Ubuntu -u root -- bash -lc "service postgresql start && exec sleep infinity"
> ```
>
> To verify status at any time:
>
> ```powershell
> wsl -d Ubuntu -u root -- pg_lsclusters
> ```
