import { bootstrap } from "@synergy-js/nexus"
//import { bunAdapter } from "@synergy-js/srvr/adapters"
//import { TestController } from "./routes/test.tsx"
import { UsersController } from "./routes/users.ts"

bootstrap({
	controllers: [
		UsersController,
	],
	interceptors: [],
	port: 5001
})
