from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0073_game_admin_editor_roles'),
    ]

    operations = [
        migrations.CreateModel(
            name='TranslationCache',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('lang', models.CharField(max_length=10)),
                ('src_hash', models.CharField(max_length=40)),
                ('src', models.TextField()),
                ('out', models.TextField()),
                ('created_at', models.DateTimeField(auto_now_add=True)),
            ],
            options={'unique_together': {('lang', 'src_hash')}},
        ),
    ]
