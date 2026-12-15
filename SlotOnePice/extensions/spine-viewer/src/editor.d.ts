declare namespace Editor {
    namespace Panel {
        function define(options: any): any;
        function open(name: string): void;
    }
    namespace Message {
        function request(module: string, message: string, ...args: any[]): Promise<any>;
        function send(module: string, message: string, ...args: any[]): void;
    }
    namespace App {
        const path: string;
    }
    namespace Project {
        const path: string;
    }
}
