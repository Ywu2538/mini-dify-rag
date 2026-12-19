package com.superunknown.minidify;

import com.superunknown.minidify.service.ChatService;
import com.superunknown.minidify.service.DocumentService;
import com.superunknown.minidify.store.InMemoryRagStore;
import java.nio.file.Files;
import java.nio.file.Path;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.ViewControllerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * Layer 1 — Spring Boot 3 entrypoint hosting the REST/SSE API and static web/ workbench on port 3000.
 */
@SpringBootApplication
public class MiniDifyApplication implements WebMvcConfigurer {

    public static void main(String[] args) {
        SpringApplication.run(MiniDifyApplication.class, args);
    }

    @Bean
    InMemoryRagStore ragStore() {
        return new InMemoryRagStore();
    }

    @Bean
    DocumentService documentService() {
        return new DocumentService();
    }

    @Bean
    ChatService chatService() {
        return new ChatService();
    }

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        Path webDir = resolveWebDir();
        if (webDir != null) {
            registry.addResourceHandler("/**")
                .addResourceLocations(webDir.toUri().toString());
        }
    }

    @Override
    public void addViewControllers(ViewControllerRegistry registry) {
        registry.addViewController("/").setViewName("forward:/index.html");
    }

    private static Path resolveWebDir() {
        for (String candidate : new String[] { "web", "../../web", "../web" }) {
            Path p = Path.of(candidate).toAbsolutePath().normalize();
            if (Files.isDirectory(p) && Files.exists(p.resolve("index.html"))) {
                return p;
            }
        }
        return null;
    }
}
