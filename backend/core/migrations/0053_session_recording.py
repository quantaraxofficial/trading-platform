from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0052_session_visitor'),
    ]

    operations = [
        migrations.CreateModel(
            name='SessionRecording',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('file', models.FileField(upload_to='backtest_videos/')),
                ('mime', models.CharField(default='video/webm', max_length=60)),
                ('size', models.BigIntegerField(default=0)),
                ('seconds', models.IntegerField(default=0)),
                ('pieces', models.IntegerField(default=0)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('session', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='recordings', to='core.replaysession')),
            ],
            options={'ordering': ['-created_at']},
        ),
    ]
