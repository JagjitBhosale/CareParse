import { closeDB, migrate } from './repositories/db.js'
try {
  await migrate()
  console.log('Migrations applied')
} finally {
  await closeDB()
}
